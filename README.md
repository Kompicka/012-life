# 012 Life — kronika našich párty

Historický fotoalbum party 012. Web běží na GitHub Pages:
**https://kompicka.github.io/012-life/**

## Jak to funguje

- Každá párty = jedna složka v [`parties/`](parties/) (formát `YYYY_MM_DD - Název`), fotky rovnou v ní.
- Po každém pushi GitHub Action fotky zmenší, rozpozná obličeje a web sám přestaví (2–10 minut).
- Na webu jde filtrovat podle lidí — jména obličejům přiřazuje Ondra na `admin.html`.

## Jak přidat fotky

1. **Přes web** — tlačítko „+“ vpravo dole (potřebuješ heslo od Ondry).
2. **Přes GitHub** — nahraj fotky do správné složky v `parties/` (Add file → Upload files).
3. **Přes Ondru** — pošli mu je a on je přidá.

## Technika

| Část | Co dělá |
|---|---|
| `scripts/build.py` | zmenšení fotek, čtení dat z názvů složek + EXIF, `manifest.json` |
| `scripts/faces.py` | detekce a rozpoznávání obličejů (dlib), clustering, jména |
| `site/` | statický web (vanilla JS + three.js pozadí) |
| `worker/` | Cloudflare Worker pro nahrávání bez GitHub účtu ([návod](worker/SETUP.md)) |
| `people/labels.json` | přiřazení jmen k obličejům (vzniká přes `admin.html`) |

Videa zatím v repu nejsou (moc velká) — časem.
