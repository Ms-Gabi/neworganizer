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

- **Cards:** every bill (open, closed, overdue, paid), the total piled up, "Paguei" to record a payment.
- **Installments:** the ones already running when I started, and every new one, weighing on the salary of each month its bill is due.

- **Import a card bill from the bank's PDF:** read on the phone with pdf.js (never uploaded), each purchase gets a category, installments become plans, duplicates are skipped, and a report (long numbers hidden) shows what could not be read.
- **Automatic capture into Pendentes:** Apple Pay (iPhone Shortcuts automation), an "Anotar gasto" shortcut (Siri or back tap) and purchase confirmation e-mails (read by the script in my own Google account every 30 minutes). Shortcuts use a capture-only code that can never read data. Categories are suggested and possible duplicates flagged.
- **Check the bank statement:** open the account statement PDF (read on the phone, never uploaded, account numbers hidden) and see what the bank has that the app does not, with a button to add each one.
- **Supermarket receipts:** photograph the receipt's QR code (NFC-e); the sheet's script fetches the government page and every item is sorted by type (meat, produce, cleaning, snacks...).
- **Groups of categories** (Alimentação, Supermercado, Transporte, Saúde e farmácia, Casa, Rajah, Cartão e banco), always A to Z.
- **Face ID lock** with a backup PIN (Ajustes → Bloqueio). It asks again after 1 minute away, and the screen is blurred in the app switcher.

Nothing made up: the app starts empty and the setup asks for my real salary, cards, installments and fixed bills.
All data stays on my phone (IndexedDB `gf-organizer`), with a copy in one private Google Sheet of mine.

## Connect the Google Sheet (once, on a computer)

1. Create a new, private Google Sheet.
2. **Extensions → Apps Script**. Paste the code from the app (**Ajustes → Planilha Google → Copiar código**, it already has my secret code).
3. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Authorize.
4. Paste the web app URL in the app and tap **Testar e conectar**.

On a new phone: **Log in** on the first screen, with the URL and the secret code (shown in Ajustes).
Never a bank connection, never card or account numbers.

## Publish (GitHub Pages)

1. Merge this branch into `main`.
2. **Settings → Pages → Deploy from a branch → `main` / `(root)`**.
3. The app lives at `https://ms-gabi.github.io/neworganizer/`.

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
