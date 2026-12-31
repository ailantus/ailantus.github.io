# ailantus.github.io – NerdMiner-C3 Firmware & Web Miner

> Güncel sürüm: **v1.3.0** (firmware `FW_VERSION 1.3.0`, Android uygulaması `v1.3`)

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
| `firmware/esp32/` | `app.bin` / `nerdminer-esp32-firmware-v1.3.0.bin` (0x10000) – klasik ESP32, BLE + HTTP |
| `firmware/esp8266/` | `app.bin` / `nerdminer-esp8266-firmware-v1.3.0.bin` (0x0) – HTTP `/stats`, `/cmd`, `/` takibi |
| `downloads/` | Android APK, firmware bin dosyaları, Windows ZIP paketleri |
| `tools/stratum_bridge.py` | WebSocket → Stratum TCP köprüsü (Python 3 stdlib) |
| `tools/telegram_watch.py` | Kartları Telegram üzerinden takip eden bot betiği (Python 3 stdlib) |

## Cihaz üzerinden takip (HTTP)

ESP32/ESP32-C3 (BLE + HTTP) ve ESP8266 (sadece HTTP) firmware'leri `http://<cihaz-ip>/` altında:

- `GET /stats` → BLE ile aynı istatistik JSON'u
- `GET /cmd?c=<komut>` → seri konsol komutları (`stats`, `start`, `stop`, `reboot`, `wifi <ssid>|<sifre>`, `pool <host>|<port>`, `addr <btc_adresi>`)
- `GET /` → küçük durum sayfası
- `GET /update` → OTA firmware güncelleme formu (`.bin`)
- `POST /update` → OTA firmware yükleme (multipart/form-data, alan: `update`); cihaz yükleyince yeniden başlar, ayarlar korunur

Android uygulaması "WiFi" sekmesindeki **Tara** düğmesi yerel /24 ağını tarar; bulunan kartlar MAC adresine göre sabit sırayla, 3 saniyede bir yenilenen canlı verilerle listelenir.

## OTA (WiFi ile güncelleme)

- **Ham binary OTA (TCP 3233 – uygulamanın kullandığı yol):** istemci `OTABIN <bayt>\n` + firmware verisini gönderir;
  cihaz `OK OTA tamamlandi` yanıtı verir ve yeniden başlar. ESP32/C3 WebServer'ın 5 sn okuma zaman aşımı sorununu aşar.
- HTTP OTA: `curl -F "update=@firmware.bin" http://<kart-ip>/update` veya tarayıcıda `http://<kart-ip>/update`
- ArduinoOTA: host `NerdMiner-C3`, port `3232`, şifre `nerdminer`  
  `pio run -e esp32-c3-super-mini-ota -t upload --upload-port <kart-ip>`
- Android uygulaması: **Firmware** sekmesi → “OTA ile Firmware Yükle (WiFi)”  
  Kaynak: Otomatik (kartın çipine göre gömülü imaj) / ESP32 / ESP32-C3 / ESP8266 / GitHub / Dosya.
  Kartın çipi ve yüklü yazılım sürümü (`v1.3.0`) uygulamada gösterilir.
- ESP32/ESP32-C3 partition tablosu: `ota_0` @ 0x10000, `ota_1` @ 0x1F0000 (1.9 MB + 1.9 MB); ESP8266 kendi eboot düzenini kullanır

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
