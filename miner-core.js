/* NerdMiner-C3 web madencisi – ortak çekirdek (tarayıcı + Web Worker + Node test).
 * SHA-256, hedef (target) hesapları ve ESP32 firmware'i ile aynı protokol yardımcıları.
 */
(function (root) {
  "use strict";

  // SHA-256 sabitleri (K)
  const SHA256_K = new Int32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  const SHA256_IV = new Int32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);

  /** SHA-256 sıkıştırma fonksiyonu. h: Int32Array(8) durum, w: Int32Array(64) mesaj kelimeleri. */
  function compress(h, w) {
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }

  /** Genel SHA-256 (Uint8Array → Uint8Array(32)). */
  function sha256(data) {
    const h = new Int32Array(SHA256_IV);
    const len = data.length;
    const bitLen = len * 8;
    const total = Math.ceil((len + 9) / 64) * 64;
    const buf = new Uint8Array(total);
    buf.set(data, 0);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(bitLen / 4294967296));
    dv.setUint32(total - 4, bitLen >>> 0);
    const w = new Int32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4);
      compress(h, w);
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) odv.setInt32(i * 4, h[i]);
    return out;
  }

  function sha256d(data) {
    return sha256(sha256(data));
  }

  function bytesToHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }

  function hexToBytes(hex) {
    const s = String(hex || "").trim();
    const out = new Uint8Array(s.length >> 1);
    for (let i = 0, j = 0; i + 1 < s.length; i += 2, j++) {
      const v = parseInt(s.substr(i, 2), 16);
      if (isNaN(v)) return out.slice(0, j);
      out[j] = v;
    }
    return out;
  }

  const HEX32 = (v) => (v >>> 0).toString(16).padStart(8, "0");

  // -------------------------------------------------------------------------
  // Hedef (target) hesapları – firmware src/target.cpp portu
  // -------------------------------------------------------------------------

  const DIFF1 = BigInt("0x00000000FFFF0000000000000000000000000000000000000000000000000000");
  const MASK256 = (1n << 256n) - 1n;
  const TWO80 = 1208925819614629174706176; // 2^80

  function targetFromNbits(nbitsHex) {
    const out = new Uint8Array(32);
    let nbits;
    try {
      nbits = BigInt("0x" + String(nbitsHex || "0").trim()) & 0xffffffffn;
    } catch (e) {
      return out;
    }
    if ((nbits & 0x00800000n) !== 0n) return out; // negatif hedef geçersiz
    const exp = Number((nbits >> 24n) & 0xffn);
    const mant = nbits & 0x007fffffn;
    const shift = exp - 3;
    for (let i = 0; i < 3; i++) {
      const idx = 31 - shift - i;
      if (idx >= 0 && idx < 32) out[idx] = Number((mant >> BigInt(8 * i)) & 0xffn);
    }
    return out;
  }

  function targetFromDifficulty(diffIn) {
    let diff = Number(diffIn);
    if (!(diff > 0) || diff < 1e-9) diff = 1e-9;
    let target;
    if (diff < 1.0) {
      let num = diff * 4294967296.0;
      if (num < 1.0) num = 1.0;
      if (num > 4294967295.0) num = 4294967295.0;
      target = (DIFF1 << 32n) / BigInt(Math.trunc(num));
    } else {
      let num = diff >= 4294967295.0 ? 0xffffffff : Math.trunc(diff + 0.5);
      if (num === 0) num = 1;
      target = DIFF1 / BigInt(num);
    }
    const masked = target & MASK256;
    return hexToBytes(masked.toString(16).padStart(64, "0"));
  }

  /** Hash (SHA-256 çıktısı, iç sıra) little-endian sayı; hedef big-endian.
   *  Dönüş: -1 hash < hedef, 0 eşit, 1 hash > hedef. */
  function hashLeCmp(hash, target) {
    for (let i = 0; i < 32; i++) {
      const hb = hash[31 - i];
      const tb = target[i];
      if (hb < tb) return -1;
      if (hb > tb) return 1;
    }
    return 0;
  }

  /** 8 adet Int32 kelimeden (SHA-256 durumu) hedef karşılaştırması. */
  function hashWordsLeCmp(h, target) {
    let idx = 0;
    for (let i = 7; i >= 0; i--) {
      const w = h[i];
      for (let b = 0; b < 4; b++) {
        const byte = (w >>> (8 * b)) & 0xff;
        const t = target[idx++];
        if (byte < t) return -1;
        if (byte > t) return 1;
      }
    }
    return 0;
  }

  /** Hash zorluğu – firmware hash_difficulty ile aynı. */
  function hashDifficulty(hash) {
    let d = 0.0;
    for (let i = 0; i < 16; i++) d = d * 256.0 + hash[31 - i];
    if (d <= 0.0) return 1e18;
    return (65535.0 * TWO80) / d;
  }

  function hashWordsDifficulty(h) {
    let d = 0.0;
    for (let i = 7; i >= 4; i--) {
      const w = h[i];
      for (let b = 0; b < 4; b++) d = d * 256.0 + ((w >>> (8 * b)) & 0xff);
    }
    if (d <= 0.0) return 1e18;
    return (65535.0 * TWO80) / d;
  }

  /** Header'ın ilk 64 baytından SHA-256 ara durumu (midstate). */
  function computeMidstate(prefix76) {
    const h = new Int32Array(SHA256_IV);
    const w = new Int32Array(64);
    const dv = new DataView(prefix76.buffer, prefix76.byteOffset, prefix76.byteLength);
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(i * 4);
    compress(h, w);
    return h;
  }

  // -------------------------------------------------------------------------
  // Biçimlendirme yardımcıları (UI)
  // -------------------------------------------------------------------------
  function fmtHashrate(hps) {
    if (hps >= 1e6) return (hps / 1e6).toFixed(2) + " MH/s";
    if (hps >= 1e3) return (hps / 1e3).toFixed(1) + " kH/s";
    return Math.round(hps) + " H/s";
  }

  function fmtHashes(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(2) + " GH";
    if (n >= 1e6) return (n / 1e6).toFixed(2) + " MH";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + " kH";
    return String(n);
  }

  function fmtDiff(d) {
    if (!(d > 0)) return "-";
    if (d >= 1000) return d.toFixed(1);
    if (d >= 1) return d.toFixed(3);
    return d.toFixed(6);
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const p2 = (x) => String(x).padStart(2, "0");
    return h > 0 ? `${h}:${p2(m)}:${p2(r)}` : `${p2(m)}:${p2(r)}`;
  }

  /** 8 kelimelik SHA-256 durumundan hash'in little-endian yorumdaki en anlamlı 32 biti. */
  function topWord(h) {
    const w = h[7];
    return (((w & 0xff) << 24) | (((w >>> 8) & 0xff) << 16) | (((w >>> 16) & 0xff) << 8) | ((w >>> 24) & 0xff)) >>> 0;
  }

  root.MinerCore = {
    SHA256_K,
    SHA256_IV,
    compress,
    sha256,
    sha256d,
    bytesToHex,
    hexToBytes,
    HEX32,
    targetFromNbits,
    targetFromDifficulty,
    hashLeCmp,
    hashWordsLeCmp,
    hashDifficulty,
    hashWordsDifficulty,
    computeMidstate,
    topWord,
    fmtHashrate,
    fmtHashes,
    fmtDiff,
    fmtDuration
  };

  if (typeof module !== "undefined" && module.exports) module.exports = root.MinerCore;
})(typeof self !== "undefined" ? self : this);
