# Notes for Claude

- Personal finance PWA, vanilla ES modules, IndexedDB, money in centavos. Tests: `npm test`.
- Home screen in English; everything else in pt-BR (R$, dd/mm). No em dashes in UI text.
- Never connect a bank, never store card or account numbers.
- Show a short plan and ask before big changes.
- Bump `VERSION` in `sw.js` and `js/app.js` on every release.
- Illustrations and icons: create them with the Canva connector (generate-image), not by hand-drawing SVG.
  Category art lives in `assets/art/cat/<icone>.png` (transparent PNG, style: hand-drawn dark teal
  marker outline with a soft pastel fill, like the sketches in `assets/art/sketch/`).
