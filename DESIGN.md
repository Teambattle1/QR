---
name: QR by TeamBattle
description: Værktøj til QR-koder og NFC-tags. Samme retning som EventDay, «Løbsskilte» i nat-udgaven.
colors:
  night: "#0b0b0b"
  night-surface: "#151515"
  night-raised: "#1f1f1f"
  hairline: "#333331"
  hairline-strong: "#4a4a47"
  ink: "#f4f4f2"
  muted: "#b4b4ae"
  signalorange: "#c63c0b"
  postmarker-orange: "#f1592a"
  status-red: "#ff8a80"
  status-green: "#0f5b3f"
  paper: "#ffffff"
typography:
  headline: { fontFamily: "Archivo, sans-serif", fontSize: "28px", fontWeight: 800, lineHeight: 1.15 }
  title: { fontFamily: "Archivo, sans-serif", fontSize: "20px", fontWeight: 800, lineHeight: 1.15 }
  body: { fontFamily: "Outfit, sans-serif", fontSize: "16px", fontWeight: 400, lineHeight: 1.5 }
  small: { fontFamily: "Outfit, sans-serif", fontSize: "15px", fontWeight: 400, lineHeight: 1.4 }
rounded: { control: "10px", card: "12px", sheet: "20px" }
---

# Design System: QR by TeamBattle

QR hører til EventDay-familien. Mastervejledningen er EventDays `DESIGN.md`; her står kun det, der gælder i QR.

- **Farver**: sort bund og én signalorange (`--accent`) med hvid tekst på det næste skridt og på det valgte. Postorange (`--accent-l`) er kun til kant og fokus. Alle farver er variabler øverst i `qr.css`.
- **Skrift**: Archivo 800 til overskrifter, Outfit til resten. Mindst 14 px, felter 16 px. Ingen VERSALER som pynt.
- **Papir**: en QR-kode vises altid på hvid bund med hvid kant, og print er altid lyst.
- **Ark**: alt om én kode ligger i et ark (`sheet()`): fra bunden på telefon, midt på computer. Ét ark ad gangen.
- **Valg**: QR / NFC / Billede og siderne Koder / Ny kode / Scan bruger samme delte knap som GEAR og MY.
- **Ikoner**: Lucide-streger i symbolerne øverst i `index.html`. Ingen emojis, ingen glød.
- **Tryk**: mindst 44 px, hovedknapper 48 px.
