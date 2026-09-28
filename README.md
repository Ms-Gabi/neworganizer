# GF Finance Tracker

*keeping up with my girls' math* ♡

My personal finance app. It installs on the iPhone home screen, opens full screen and works offline.
Goal: understand why I can't save money and where it is going.

- **Diagnosis month:** for the first 30 days I only record everything. No budget.
- **Gotinhas:** small spending that repeats (delivery, apps, coffee) and how much it adds up to per month and per year.
- **Subscriptions:** the ones I registered plus charges that look like one (same name and amount, every month).
- **Fixed vs variable** spending and the **cost per day**.
- **How much was really left** each month (income minus every spending).
- **Rule:** every recurring cost must fit in the salary. Freelas are for saving: 90% goes to savings by default.
- Only after the diagnosis: a **suggested budget** based on what really happened.

All data stays on my phone (IndexedDB `gf-organizer`). Later, a copy in one Google Sheet of mine.
Never a bank connection, never card or account numbers.

## Publish (GitHub Pages)

1. Merge this branch into `main`.
2. **Settings → Pages → Deploy from a branch → `main` / `(root)`**.
3. The app lives at `https://msgabigf.github.io/organizer/`.

## Install on the iPhone

1. Open the link in **Safari**.
2. **Share → Add to Home Screen → Add**.
3. Always open it from the icon.

> ⚠️ Deleting the icon deletes the data on the phone. Download a backup now and then in **Mais → Ajustes → Backup**.

## Develop

Plain HTML, CSS and JavaScript, no build. Run locally: `python3 -m http.server` and open `http://localhost:8000`.
Tests for the money math: `npm test` (Node 20+). Data structure: [`DATA.md`](DATA.md).

On every release, bump `VERSION` in `sw.js` (and in `js/app.js`) so the phone gets the update.
Based on [trackingfinances](https://github.com/msgabigf/trackingfinances), without the couple parts.
