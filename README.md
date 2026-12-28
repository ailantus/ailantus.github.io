# ailantus.github.io – NerdMiner-C3 Firmware & Web Miner

Bu depo <https://ailantus.github.io/> adresindeki GitHub Pages sitesidir.

## Sayfalar

| Sayfa | Açıklama |
|---|---|
| `index.html` | Ana sayfa: tarayıcıdan USB ile firmware yükleme (ESP Web Tools), indirmeler, Windows rehberi |
| `mine.html` | **Web Madenciliği:** tarayıcıda SHA-256 madenciliği (Stratum TCP, WebSocket köprüsü ile) |
| `flash.html` | USB flash ve manuel `esptool` komutları (Linux / macOS / Windows) |
| `upload.html` | Yerel dosya seçip indirme bağlantısı oluşturma |
| `manifest.json` | ESP Web Tools firmware manifesti (ESP32-C3) |
| `firmware/esp32c3/` | `bootloader.bin` (0x0), `partitions.bin` (0x8000), `otadata.bin` (0xe000), `app.bin` (0x10000) |
| `downloads/` | Android APK |
| `tools/stratum_bridge.py` | WebSocket → Stratum TCP köprüsü (Python 3 stdlib) |

## Web madenciliği nasıl çalışır?

Tarayıcılar ham TCP soketi açamaz. `mine.html`, `ws://localhost:8768` adresine bağlanır;
`tools/stratum_bridge.py` bu WebSocket bağlantısını havuzun Stratum TCP portuna aktarır.

```bash
# Linux / macOS
python3 tools/stratum_bridge.py

# Windows
py tools\stratum_bridge.py
```

Varsayılanlar: `127.0.0.1:8768` → `54.215.229.72:3333`.
Havuz değiştirmek için: `--pool 54.215.229.72 --pool-port 3333`.

Sonra <https://ailantus.github.io/mine.html> sayfasında **MADENCİLİĞİ BAŞLAT**'a basın.

- Varsayılan havuz/worker: `54.215.229.72:3333` · `bc1qqzv96u7mlps8ys6ungluvxwljgxl589yy420wk`
- Hash hesabı Web Worker'lar üzerinde paralel yapılır (`miner-worker.js`, `miner-core.js`).
- Protokol firmware (`nerdminer-c3`) ile birebir aynıdır: subscribe → authorize → suggest_difficulty →
  notify/set_difficulty → submit.
