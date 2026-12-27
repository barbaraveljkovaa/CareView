# Положи во Скопје

Игра за возачки испит низ центарот на Скопје. Статична страница (three.js), без build чекор.

- `index.html`, `style.css`: екрани и HUD
- `roads.js`: граф на улици, рути, семафори
- `world.js`: 3D град, знаци, возила
- `game.js`: возење, сообраќај, испитувач, бодување
- `map.json`: податоци за мапата, © OpenStreetMap contributors (ODbL)
- `build_map.py`: прави `map.json` од OSM XML

Локално: `python3 -m http.server` во оваа папка, па отвори `http://localhost:8000`.

Нова мапа: смени ги границите на почетокот на `build_map.py`, симни OSM XML од
`https://api.openstreetmap.org/api/0.6/map?bbox=...` (во делови) и пушти
`python3 build_map.py map.json делови*.osm`.

Бодувањето и местата на камерите се правила на играта, не официјални.
