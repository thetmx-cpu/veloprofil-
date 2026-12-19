# Veloprofil — Przekrój trasy rowerowej GPX

Interaktywna aplikacja webowa do analizy tras rowerowych z plików `.gpx`:

- **Przekrój wysokościowy SVG** kolorowany według nachylenia (`%`), z zaznaczaniem odcinków, przybliżaniem oraz eksportem wykresu do PNG.
- **Automatyczne wykrywanie ciekawych miejsc po drodze** (szczyty, przełęcze, miasta, wsie, zamki, wieże widokowe, schroniska) z Wikipedii (`pl`, `cs`, `sk`, `de`, `en`), Wikidata SPARQL, Photon OSM i Overpass.
- **Wykrywanie podjazdów** wraz z kategorią trudności (`HC`, `Kat. 1–4`).
- **Interaktywna mapa** (CyclOSM Rowerowa, Esri Topo, Esri Drogowa, Esri Satelita) zsynchronizowana z wykresem wysokości i opcją dodawania własnych punktów.
- **Samodzielny plik HTML** (`veloprofil.html`) budowany za pomocą `vite-plugin-singlefile`.

## Uruchomienie lokalne

```bash
npm install
npm run dev
```

## Budowanie pojedynczego pliku HTML

```bash
npm run build
```
