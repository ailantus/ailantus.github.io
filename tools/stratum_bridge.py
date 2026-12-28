#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Stratum TCP <-> WebSocket köprüsü (NerdMiner-C3 web madencisi için).

Tarayıcılar doğrudan TCP soketi açamaz; bu küçük köprü, tarayıcıdaki
mine.html sayfası ile Stratum havuzu (ör. 54.215.229.72:3333) arasında
WebSocket -> TCP aktarımı yapar. Yalnızca Python standart kütüphanesi kullanır.

Kullanım:
    python3 tools/stratum_bridge.py
    python3 tools/stratum_bridge.py --port 8768 --pool 54.215.229.72 --pool-port 3333

Windows:
    py tools\\stratum_bridge.py

Sayfa: https://ailantus.github.io/mine.html  (veya yerel: http://localhost:8000/mine.html)
"""
import argparse
import base64
import hashlib
import socket
import socketserver
import struct
import sys
import threading
import time
import urllib.parse

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def log(msg):
    ts = time.strftime("%H:%M:%S")
    try:
        print("[%s] %s" % (ts, msg), flush=True)
    except Exception:
        pass


def recv_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("baglanti kapandi")
        buf += chunk
    return buf


def ws_frame(opcode, payload=b""):
    header = bytearray([0x80 | opcode])
    n = len(payload)
    if n < 126:
        header.append(n)
    elif n < 65536:
        header.append(126)
        header += struct.pack(">H", n)
    else:
        header.append(127)
        header += struct.pack(">Q", n)
    return bytes(header) + payload


class WsHandler(socketserver.BaseRequestHandler):
    def handle(self):
        sock = self.request
        try:
            sock.settimeout(None)
        except OSError:
            pass

        # --- HTTP WebSocket el sikismasi ---
        data = b""
        try:
            while b"\r\n\r\n" not in data:
                chunk = sock.recv(4096)
                if not chunk:
                    return
                data += chunk
                if len(data) > 65536:
                    return
        except OSError:
            return

        head = data.split(b"\r\n\r\n", 1)[0].decode("utf-8", "replace")
        lines = head.split("\r\n")
        parts = lines[0].split(" ")
        if len(parts) < 2 or parts[0] != "GET":
            try:
                sock.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
            except OSError:
                pass
            return

        parsed = urllib.parse.urlparse(parts[1])
        qs = urllib.parse.parse_qs(parsed.query)
        host = qs.get("host", [self.server.default_host])[0] or self.server.default_host
        try:
            port = int(qs.get("port", [self.server.default_port])[0])
            if port < 1 or port > 65535:
                port = self.server.default_port
        except (TypeError, ValueError):
            port = self.server.default_port

        headers = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        key = headers.get("sec-websocket-key")
        if not key:
            try:
                sock.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
            except OSError:
                pass
            return

        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Accept: %s\r\n\r\n" % accept
        )
        try:
            sock.sendall(resp.encode())
        except OSError:
            return

        peer = "%s" % (self.client_address[0],)
        log("Tarayici baglandi (%s) -> havuz %s:%s" % (peer, host, port))

        write_lock = threading.Lock()

        def ws_send(opcode, payload=b""):
            with write_lock:
                sock.sendall(ws_frame(opcode, payload))

        def ws_text(text):
            ws_send(0x1, text.encode("utf-8"))

        # --- Havuza TCP baglantisi ---
        try:
            pool = socket.create_connection((host, port), timeout=8)
        except OSError as e:
            msg = "Havuz baglantisi kurulamadi: %s:%s (%s)" % (host, port, e)
            log(msg)
            try:
                ws_text('{"id":null,"method":"mining.set_difficulty","params":[1]}\n')
                ws_text('{"id":null,"error":[0,"%s"],"result":null}\n' % msg.replace('"', "'"))
            except OSError:
                pass
            try:
                ws_send(0x8, b"")
            except OSError:
                pass
            return

        # Onemli: create_connection'in 8 sn'lik zaman asimi soket uzerinde kalir;
        # havuzun isler arasinda sessiz kaldigi anlarda okumayi kesmemesi icin kaldirilir.
        pool.settimeout(None)

        stop_evt = threading.Event()

        def pool_to_ws():
            buf = b""
            try:
                while not stop_evt.is_set():
                    chunk = pool.recv(4096)
                    if not chunk:
                        log("Havuz baglantiyi kapatti (%s:%s)" % (host, port))
                        break
                    buf += chunk
                    while b"\n" in buf:
                        line, buf = buf.split(b"\n", 1)
                        if line.strip():
                            ws_text(line.decode("utf-8", "replace") + "\n")
            except OSError as e:
                if not stop_evt.is_set():
                    log("Havuz okuma hatasi: %s" % e)
            finally:
                if not stop_evt.is_set():
                    # Havuz tarafi bitti: tarayiciya kapanis cercevesi gonder,
                    # ana dongunun bloklu okumasini uyandir.
                    try:
                        ws_send(0x8, b"")
                    except OSError:
                        pass
                    try:
                        sock.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                stop_evt.set()

        t = threading.Thread(target=pool_to_ws, daemon=True)
        t.start()

        # --- WebSocket -> havuz ---
        frag_op = None
        frag_data = b""
        try:
            while not stop_evt.is_set():
                b1, b2 = recv_exact(sock, 2)
                fin = (b1 & 0x80) != 0
                opcode = b1 & 0x0F
                masked = (b2 & 0x80) != 0
                length = b2 & 0x7F
                if length == 126:
                    length = struct.unpack(">H", recv_exact(sock, 2))[0]
                elif length == 127:
                    length = struct.unpack(">Q", recv_exact(sock, 8))[0]
                mask = recv_exact(sock, 4) if masked else None
                payload = recv_exact(sock, length) if length else b""
                if mask:
                    payload = bytes(payload[i] ^ mask[i % 4] for i in range(len(payload)))

                if opcode == 0x8:  # close
                    log("Tarayici WebSocket baglantisini kapatti")
                    break
                elif opcode == 0x9:  # ping
                    ws_send(0xA, payload)
                elif opcode == 0xA:  # pong
                    pass
                elif opcode in (0x1, 0x2):
                    if fin:
                        opcode_eff, data_eff = opcode, payload
                    else:
                        frag_op, frag_data = opcode, payload
                        continue
                elif opcode == 0x0:  # continuation
                    frag_data += payload
                    if not fin:
                        continue
                    opcode_eff, data_eff = frag_op or 0x1, frag_data
                    frag_op, frag_data = None, b""
                else:
                    continue

                if data_eff:
                    if not data_eff.endswith(b"\n"):
                        data_eff += b"\n"
                    pool.sendall(data_eff)
                    try:
                        log("-> %s" % data_eff.decode("utf-8", "replace").strip()[:300])
                    except Exception:
                        pass
        except (OSError, ConnectionError) as e:
            if not stop_evt.is_set():
                log("Kopru hatasi: %s" % e)
        finally:
            stop_evt.set()
            try:
                pool.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                pool.close()
            except OSError:
                pass
            try:
                ws_send(0x8, b"")
            except OSError:
                pass
            log("Tarayici ayrildi (%s)" % peer)


class BridgeServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    default_host = "54.215.229.72"
    default_port = 3333


def main():
    ap = argparse.ArgumentParser(description="Stratum TCP <-> WebSocket koprusu")
    ap.add_argument("--listen", default="127.0.0.1", help="dinlenecek adres (varsayilan 127.0.0.1)")
    ap.add_argument("--port", type=int, default=8768, help="WebSocket portu (varsayilan 8768)")
    ap.add_argument("--pool", default="54.215.229.72", help="varsayilan havuz adresi")
    ap.add_argument("--pool-port", type=int, default=3333, help="varsayilan havuz portu")
    args = ap.parse_args()

    BridgeServer.default_host = args.pool
    BridgeServer.default_port = args.pool_port

    srv = BridgeServer((args.listen, args.port), WsHandler)
    print("=" * 60)
    print("  Stratum WebSocket koprusu calisiyor")
    print("  WebSocket : ws://%s:%d" % (args.listen, args.port))
    print("  Havuz     : %s:%d" % (args.pool, args.pool_port))
    print("  Sayfa     : https://ailantus.github.io/mine.html")
    print("  Durdurmak: Ctrl+C")
    print("=" * 60, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nKapatiliyor...")
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
