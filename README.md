# QR by TeamBattle

qr.eventday.dk: lav, gem, print og scan QR-koder, og skriv dem på NFC-tags. Koder på gear og lager laves i GEAR.

Siden er ren HTML, CSS og JavaScript uden build. Åbn den fra en webserver (fx `python3 -m http.server`); kamera og NFC kræver HTTPS eller `localhost`.

| Fil | Indhold |
|-----|---------|
| `index.html` | siderne Koder, Ny kode og Scan + ikoner |
| `qr.css` | udseende og print |
| `qr.js` | data, ark, formular og scanning |
| `code.js` | reglerne for de printede koder (testes med `node --test tests/*.test.mjs`) |
| `guest.html` | siden, en gæst rammer, når hun scanner en kode med tæller |
| `scan.js` | kamera og aflæsning (telefonens egen læser, ellers jsQR og ZXing) |
| `print.js` | tegning af koder, kort i kreditkortstørrelse og A4-ark |
| `nfc.js` | kopi af GEAR's NFC-del |
| `vendor/` | jsQR, ZXing og qrcode, lavet med esbuild |
| `sso.js`, `staff-sms.js`, `checklist/` | login og Checklist mode (fælles kopier) |
