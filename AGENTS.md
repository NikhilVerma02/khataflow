# Expense Tracker: build specification

This file is the source of truth for the project. Read all of it before writing code. Items under "Requirements" come from the owner and are mandatory. Items under "Suggestions" are recommended defaults.

## 1. Goal
A web app to record every payment, see where money goes, know how much can still be spent this month, split some expenses with a flatmate, and see what each credit card statement will ask to be paid. Used mainly on a phone, also on a laptop.

## 2. Requirements (mandatory)
- R1. One web app that works well on both mobile and laptop. Mobile comes first.
- R2. History is saved permanently. Past data is always available.
- R3. Open-source technology and no paid services, APIs or libraries. One approved exception: Google's Gemini API free tier (R15), which is free but not open source.
- R4. Attractive, easy to use, robust, and usable by other people too.
- R5. The user adds each transaction by hand, choosing payment method and split condition.
- R6. Multiple UPI apps: PhonePe, Google Pay, Kotak bank app UPI.
- R7. A UPI payment can be funded by a RuPay credit card or a bank account.
- R8. Multiple credit cards. The user can add, edit and archive cards, accounts and apps.
- R9. Multiple shopping platforms: Flipkart, Zepto, BigBasket and any other.
- R10. Some transactions are split with a flatmate and some are not.
- R11. No need to open each payment app to work out who owes what.
- R12. Detailed month-end summary: total spent, where it was spent, and how much to collect from the flatmate.
- R13. The user enters each credit card's statement generation date, and the card summary follows that billing cycle.
- R14. The user can set a monthly budget and see how much can still be spent.

- R15. Integrate Google's free LLM into the app (section 9). Everything else must work without it.

## 3. Business rules (do not change without asking)

### 3.1 Separate three things on every transaction
- Merchant: where the purchase happened (Zepto)
- Paid via: the app or method (PhonePe, card swipe, online checkout, cash)
- Paid from: the funding source (bank account, RuPay card, other card, cash)

A UPI payment funded by a RuPay card belongs to that card's statement, whichever UPI app was used.

### 3.2 Card statement cycle
For statement day D and statement month M:
- statementDate(M) = day D of M, or the last day of M if M is shorter
- the cycle starts the day after statementDate(M-1) and ends on statementDate(M), both inclusive

Required results for D = 14:

| Transaction date | Statement |
|---|---|
| 14 Nov 2026 | November 2026 |
| 15 Nov 2026 | December 2026 |
| 14 Dec 2026 | December 2026 |
| 15 Dec 2026 | January 2027 |

- Use the transaction date, not the date it was typed in.
- Each card has its own statement day and due day.
- The due date is the first due day after the statement date. Allow editing it for a single statement.
- Allow moving one transaction to another statement (banks sometimes post late).
- Store dates as YYYY-MM-DD local dates. Never derive them through UTC conversion.

### 3.3 Money and split
Store all money as integer paise. Never use floats for storage or totals.

Split options: "Only mine", "Split 50/50", "Split part of it" (enter the shared amount S). For 50/50, S is the whole amount. Let half = floor(S / 2).

| Paid by | Split | My expense | Balance (positive: flatmate owes me) |
|---|---|---|---|
| Me | Only mine | amount | 0 |
| Me | Shared S | amount - half | +half |
| Flatmate | Shared S | S - half | -(S - half) |
| Flatmate | Only mine (bought for me) | amount | -amount |

- Require 0 <= S <= amount, and S > 0 for a partial split.
- When the flatmate paid, do not ask for my payment app or source, and exclude the entry from my cards.
- A settlement records money moving between me and the flatmate, in either direction, full or partial. It changes the balance only, never expense.
- A credit card bill payment is a transfer, not an expense.
- A refund reduces the expense, the card total and the flatmate's share of the original transaction.

### 3.4 Budget
- Budget counts only my expense, not the flatmate's share.
- Left = monthly budget - my expense this month.
- Safe to spend per day = max(0, left) / days remaining including today.

## 4. Screens
1. Home: my spend this month, budget progress, safe to spend per day, flatmate balance with "Settle up", each card's statement total and due date, recent entries.
2. Add: a "Quick add" text box (section 9) above the form. Form fields: amount (numeric keypad, focused first), merchant with suggestions, date (default today), category, who paid, paid via, paid from, split, note. One-tap chips; remember the last choices per merchant.
3. History: search; filter by month, merchant, category, app, source and shared; edit; delete with undo.
4. Summary, with two views:
   - Calendar month: total paid by me, my actual expense, amount to collect or owe, breakdown by merchant, category, app and source, charts, list of shared items.
   - Card statement: card and statement month, cycle dates, due date, total to pay the bank, flatmate's share inside it, every transaction.
5. Settings: budget, cards and accounts, apps, categories, flatmate name, theme, backup and restore, delete all data.

Summaries export to CSV and PDF, and the flatmate summary can be shared as text (Web Share API, with copy as fallback). Month summary "to collect" covers that month; Home shows the running balance across all months.

## 5. Suggestions

### 5.1 Tech stack
| Layer | Choice |
|---|---|
| Frontend | React, TypeScript (strict), Vite |
| Styling | Tailwind CSS |
| Routing and validation | React Router, Zod |
| Local database | Dexie (IndexedDB) |
| PWA | vite-plugin-pwa (Workbox) |
| Charts | Apache ECharts |
| Tests | Vitest, Playwright |
| LLM | Gemini API free tier, google-genai Python SDK, called only from FastAPI |
| Backend (from phase 5) | FastAPI, SQLAlchemy, Alembic, PostgreSQL |
| Deployment | Docker Compose, Caddy |

Use current stable versions and commit the lock file. Check that each dependency has an open-source license.

### 5.2 Architecture
- Local-first: the app works fully offline and writes to IndexedDB.
- Keep business rules (split, cycle, totals) in pure functions in `src/domain/`, separate from UI.
- UI reads data through a repository layer so sync can be added without rewriting screens.

```
src/
  domain/      split.ts, cycle.ts, totals.ts and their tests
  data/        db.ts, repositories, backup.ts
  features/    home, add, history, summary, settings
  components/  shared UI
```

### 5.3 Data model
- PaymentSource: id, name, type (bank, credit_card, cash), statementDay?, dueDay?, archived
- PaymentApp: id, name, archived
- Category: id, name, monthlyLimit?
- Transaction: id, type (expense, refund, settlement), date, amountPaise, merchant, categoryId, paidBy (me, flatmate), appId?, sourceId?, sharedPaise, statementOverride?, refundOf?, note, createdAt, updatedAt, deletedAt?
- Settings: monthlyBudgetPaise, flatmateName, theme

Use UUIDs and soft delete, so sync is safe later. Never store full card numbers, CVV, UPI PIN or bank passwords; cards are nicknames only.

### 5.4 Design and usability
- Adding a normal expense should take under 10 seconds.
- Bottom navigation on phone, side navigation on laptop. Large Add button.
- Light and dark themes, readable contrast, touch targets of at least 44 px.
- Indian number format and ₹. Dates shown like 14 Dec 2026.
- Clear empty states, inline form errors, undo after delete.
- Keyboard accessible with labelled inputs; respect reduced motion.

### 5.5 Robustness
- Validate all input, including imported files.
- Versioned database migrations; never lose data on an update.
- Request persistent storage with `navigator.storage.persist()`.
- JSON backup and restore with a version number and a confirmation before overwrite. Remind the user if the last backup is over 14 days old.
- Protect CSV export against formula injection.
- No analytics or third-party scripts.

### 5.6 Extra features (after the core works)
Recurring expenses (rent, subscriptions), card due reminders, budget alerts at 80% and 100%, category limits, savings goals, bank and card statement CSV/PDF import with duplicate detection (pdfplumber on the backend), Android share target for payment screenshots.

## 6. Build phases
1. Domain functions and tests. All tables in section 3 must pass.
2. Database, settings, add, edit, delete, history.
3. Home, both summaries, settlements, budget, charts.
4. PWA install and offline, backup and restore, CSV and PDF, dark mode.
5. LLM features (section 9), with a small FastAPI backend.
6. Multi-user sync (ask before starting): accounts with Argon2 password hashing, secure HttpOnly cookies, CSRF protection, rate limiting, every query filtered by user, incremental sync with updatedAt and soft delete, daily database backups, HTTPS via Caddy. Users can export and delete their data.
7. Items from 5.6, one at a time (ask which).

In phases 1 to 5 each device holds its own data; move it with backup and restore.

## 7. How you must work
- Show a short plan before each phase. Stop after each phase for review.
- Run type check, lint, tests and build before calling a phase done, and report the real results.
- Add Playwright tests for: adding a split expense, both summaries, backup and restore, offline reload. Test at 360 px and desktop widths.
- Keep a README with exact setup, run, test and deploy commands.
- Do not add paid services, and do not enable billing on the Google project. Do not commit secrets or user data.
- If a requirement is unclear or conflicts with another, ask instead of guessing.

## 8. Acceptance checks
- ₹1,000 paid by me with ₹600 shared: my expense ₹700, to collect ₹300.
- Flatmate then pays ₹400 split 50/50: my expense rises by ₹200, balance becomes ₹100 owed to me.
- Settling ₹100 makes the balance zero and leaves expense unchanged.
- Sharing 101 paise 50/50: flatmate 50, me 51.
- Statement day 14 gives the table in 3.2. Statement day 31 works in February and across the new year.
- The app installs on a phone, opens offline and keeps data after restart.

## 9. LLM integration (phase 5)

### 9.1 Role
The LLM only turns language or text into structured data. All money maths, splits, card cycles and totals come from the functions in `src/domain/`.

### 9.2 Model and setup
- Provider: Gemini API free tier, key from Google AI Studio, no billing account.
- Default model: `gemini-3.5-flash-lite`, set by `GEMINI_MODEL` so it can be changed without code edits.
- Check the current official docs (https://ai.google.dev/gemini-api/docs) for SDK usage, structured output, model availability and rate limits before coding. Do not rely on memory.

### 9.3 Architecture
Browser -> FastAPI (`server/`) -> Gemini API
- The API key lives only in the server `.env`, which is in `.gitignore`. Never put it in frontend code.
- Require a secret access token on every LLM endpoint, restrict CORS to the app's origin, rate limit, and serve over HTTPS.
- Do not log prompts or expense data.

### 9.4 Features, in this order
1. Quick add: "420 zepto gpay rupay split half" returns a draft that fills the Add form. Include voice input only if the user asks.
2. Ask my data: "grocery spend in December?" The model returns a query from a fixed, validated set (metric, date range or card statement, filters). The app runs it locally. No free-form SQL, and results are not sent back to the model.
3. Screenshot to draft: read text on the device with Tesseract.js, mask account, card and UPI reference numbers, show the text for review, then send it.
4. Monthly insights: short notes from aggregated totals only. Off by default.

Quick add output (validate on server and client):
{ amount, merchant, category, date, paidBy, app, source, splitMode, sharedAmount }
Amounts are rupee strings; code converts them to paise. Unknown fields are null. Never guess a payment source.

### 9.5 Privacy (mandatory)
On the free tier, Google may use submitted content to improve its products.
- LLM features are off until the user turns them on after reading that notice. Each user consents for themselves.
- Send the minimum: the typed text, today's date and the names of categories, apps and card nicknames. Never send history, balances, the flatmate's real name, card or account numbers, or UPI IDs.

### 9.6 Reliability
- Never save model output without the user confirming the filled form.
- On timeout, offline, rate limit or invalid output, show a short message and keep the typed text. Manual entry always works.
- Cap retries and never fall back to a paid model.

### 9.7 Tests
- Mock the model in automated tests.
- Keep at least 30 sample sentences (English and Hinglish) with expected drafts, and a command that scores the real model against them.
- Test missing fields, invalid JSON, rate limit, offline, LLM switched off, and input that tries to give the model instructions.
