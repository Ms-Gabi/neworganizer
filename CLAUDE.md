# Notes for Claude

- Personal finance PWA, vanilla ES modules, IndexedDB, money in centavos. Tests: `npm test`.
- The whole app is in pt-BR (R$, dd/mm), except the slogan "keeping up with my girls' math", which stays in English. No em dashes in UI text.
- Later (asked by the user): a language setting in Ajustes (Português / English), with all UI text moved to a dictionary.
- Never connect a bank, never store card or account numbers.
- Show a short plan and ask before big changes.
- Bump `VERSION` in `sw.js` and `js/app.js` on every release.
- Illustrations and icons: create them with the Canva connector (generate-image), not by hand-drawing SVG.
  Category art lives in `assets/art/cat/<icone>.png` (transparent PNG, style: hand-drawn dark teal
  marker outline with a soft pastel fill, like the sketches in `assets/art/sketch/`).
- Publishing: GitHub Pages builds from `main` (repo Ms-Gabi/neworganizer). A merge done by Claude through the API does not start the Pages build, so open the PR and let the user tap Merge on GitHub.
