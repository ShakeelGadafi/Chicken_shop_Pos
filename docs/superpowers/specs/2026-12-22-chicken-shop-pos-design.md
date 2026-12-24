# Chicken Shop POS: Build Design

**Date:** 2026-12-22
**Status:** approved by the owner 2026-12-22. Revised 2026-12-24 at the owner's request: loss counted once, reconcile can always be saved, cancelling GRNs and payments, backup, cash and loss controls.

**Reads with**
- `docs/business-logic.md`: the agreed shop rules. This document does not repeat them.
- `PRODUCT.md`: users, operating context and stack.
- Figma file "CrediFlow — Back Office Redesign", page "Chicken Shop POS": 26 screens. The look is final as drawn.

**Marking.** A line marked *(call)* is a decision made while writing this design, not one the owner stated. Each can be changed before building starts.

---

## 1. Intent

A point of sale for one small chicken-and-grocery shop, on one Windows PC, that works with no internet.

It has to:
- make counter billing fast and keyboard-driven
- never block a sale
- put chicken stock right once a day by weighing leftovers
- track credit customers and supplier bills the way the owner's CrediFlow app does
- end every day with a cash count that balances

**Goals**
- Every rule in `docs/business-logic.md` works as written.
- Every Figma screen exists and behaves as drawn.
- Day-to-day use needs mouse, keyboard and barcode scanner only. There is no setup after installation.

**Non-goals**
- Everything in section 12 of the business logic: multi-branch, returns after close, split card/cash, loyalty, SMS/WhatsApp, scale cable, an expenses module, average cost, barcode labels.
- A second computer, cloud sync, or remote access.

**Anti-goals.** Any of these makes it a failure even if it "works":
- A sale refused because of stock.
- Money held in floating-point numbers.
- A day that cannot be closed because the totals cannot be explained.
- Anything that needs the internet to bill.

## 2. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen by owner)** | Local web app. One Express server on the shop PC serves the React build and the API. PostgreSQL runs on the same PC. Chrome runs full-screen and prints silently to the 80mm printer. | Same shape as CrediFlow, least new to learn. The cash drawer relies on the printer driver opening it after each print. |
| B | Same app wrapped in Electron | Exact printer and drawer control, but adds installer and auto-update work. |
| C | Server prints raw ESC/POS to the printer | Exact receipts and a reliable drawer kick, but USB printers on Windows are fiddly and receipts are hard to preview. Kept as the fallback for the drawer only. |

## 3. Stack (owner's decision)

- **Client:** React 19, Vite, Tailwind CSS 4, shadcn/ui, React Query, axios, react-router, lucide-react, sonner for toasts *(call: sonner is shadcn's toast)*.
- **Server:** Node 22 LTS, Express 5, Prisma 5, PostgreSQL 16, zod, winston, bcrypt, jsonwebtoken, express-rate-limit, helmet.
- **Modules:** both apps use ES modules *(call)*. CrediFlow is CommonJS; this is the one deliberate difference.
- **Separate apps** (owner, 2026-12-24): `frontend/` and `backend/` each have their own packages, build and `.env`. Nothing is shared by import.
- **Fonts:** self-hosted through `@fontsource` packages (DM Sans, Cascadia Mono), so nothing loads from the web.

## 4. Repository layout

```
frontend/          React app (Vite), own package.json and .env. Build output: frontend/dist
backend/           own package.json and .env
  prisma/          schema.prisma, migrations, seed.js
  scripts/         dev-db.js, install-service.ps1, start-kiosk.bat, restore.js
  src/
    app.js         express app: helmet, cors, json, /api routes, built frontend, /photos
    server.js      listen on 127.0.0.1:4000
    config/        prisma.js, logger.js (winston), env.js (zod-validated env)
    middleware/    auth, permission (with owner override), validate (zod), error
    routes/ services/   one file per module
    logic/         pure code with no DB: zod schemas, permission keys, reconcile math,
                   FEFO, oldest-first allocation, expected cash, weight-from-amount,
                   part cost, bill rounding (unit tested)
docs/
```

## 5. How it runs

### 5a. Hosted, for now (owner, 2026-12-24)

- Frontend on Vercel, backend on Render, PostgreSQL on Neon, as CrediFlow v2 is. The hosted app needs the internet; the shop PC setup (5b) does not. They are the same code with different `.env` files.
- A 4-digit PIN is not enough on the internet. Each computer enters a **shop password** once (`SHOP_PASSWORD`, 12+ characters, required when hosted). Before that the backend gives nothing, not even staff names. Changing it locks every computer again.
- Only one backend process may run: pending owner PIN approvals are kept in memory.
- Backups to a USB drive run only on the shop PC. A hosted database is backed up by its host.

### 5b. On the shop PC (works offline; owner, 2026-12-24)

The backend serves the built frontend (`FRONTEND_DIST`) and listens on this PC only (`HOST`, default `127.0.0.1`). The shop PC and the hosted app have **separate databases**; nothing copies between them yet. Agreed: the shop PC is the only place anything is entered. It sends a copy online when there is internet, and the online app is view only. Built after billing (section 12, stage 3).

- **PostgreSQL 16** is installed as a Windows service. The database is `chicken_pos`.
- **The server** is installed as a Windows service with NSSM *(call)*, so it starts at boot and restarts if it crashes. It listens on `127.0.0.1:4000` only, so nothing outside the PC can reach it.
- **Chrome** starts from a shortcut in the Windows Startup folder:
  `chrome.exe --kiosk --kiosk-printing http://localhost:4000`
  - `--kiosk-printing` sends `window.print()` straight to the Windows default printer with no dialog.
  - The 80mm printer must be the Windows default printer.
- **Cash drawer.** It is plugged into the printer. The printer driver's "open drawer" option is turned on, so the drawer opens on every receipt.
  - If the shop's printer driver cannot do this, the fallback is approach C for the drawer pulse only.
  - This is checked at install, not in code.
- **Updates.** Pull the code, run `npm run build`, `npx prisma migrate deploy`, then restart the service. A `backend/scripts/update.ps1` does all of these.

## 6. Data model (Prisma, PostgreSQL)

**Rules for all tables**
- Money is `Decimal(12,2)`. Weights and quantities are `Decimal(12,3)`. Never JavaScript floats: use `Prisma.Decimal` in services and send strings over JSON.
- Ids are `Int` autoincrement *(call: CrediFlow's BigInt ids caused JSON pain)*.
- Every row records `created_at`. Every user action records `user_id`.
- The time zone is Asia/Colombo. The **business date comes from the open day**, not the clock.

| Model | Key fields | Notes |
|---|---|---|
| User | name, pin_hash, role OWNER/CASHIER, permissions `String[]`, pages `String[]`, discount_limit_pct, is_active, failed_pins, locked_until | OWNER bypasses permission and page checks. `pages` are the pages staff may open. |
| Settings | single row: shop name, address, phone, receipt_footer, print_after_sale, open_drawer_after_cash, whole_chicken_item_id, normal_loss_pct (10), loss_warn_points (3), loss_pin_points (5), cash_diff_limit (50), backup_dir, last_backup_at, last_backup_error | |
| Category | name, sort | |
| Item | name, category_id, unit KG/EACH/PACK/BOTTLE, sell_price, cost_price, code (unique, the next number when left empty), barcode (unique, nullable), brand (text), supplier_id (main supplier, nullable), carton_qty (nullable), printed_price (nullable), low_stock_level, chicken_role WHOLE/PART/null, track_expiry, is_active, **stock_qty** | `stock_qty` is a cached balance, updated in the same transaction as each movement. Only one active item may have `chicken_role = WHOLE`. Nothing is priced or sold above `printed_price`, not even with the owner PIN. |
| StockMovement | item_id, batch_id (null: no date), qty (signed), type GRN/GRN_CANCEL/SALE/CANCEL/WASTAGE/RECONCILE/ADJUST, reason, note, ref_type, ref_id, unit_cost, day_id, user_id | The ledger. `stock_qty` must always equal the sum of `qty`. |
| ItemPhoto | item_id, data (JPEG) | One per item. |
| PriceChange | item_id, price, user_id, at | One row for each new selling price. Gives the price history and "yesterday". |
| Batch | item_id, grn_line_id (null when it came from a count), expiry_date, qty_in, qty_left | Only for items that track expiry. `qty_left` equals the sum of its movements, and an item's batches never add up to more than its stock. |
| Day | business_date, status OPEN/CLOSED, opening_cash, opened_by, closed_by, expected_cash, counted_cash, first_counted_cash, denominations JSON, difference, difference_reason, cash_left, report JSON (the day report as it was at closing) | A partial unique index allows only one OPEN day. |
| Bill | kind SALE/OPENING, bill_no (unique, next number taken while the open day row is locked, so there are no gaps; null for OPENING), request_id (unique, so a retry never saves a sale twice), day_id (null for OPENING), status HELD/PAID/CANCELLED/DISCARDED, customer_id, subtotal, discount, rounding, total, method CASH/CARD/CREDIT, cash_received, change_given, paid_now, credit_amount, credit_paid, credit_status UNPAID/PARTIAL/PAID, due_date, created_by, cancelled_by, cancel_reason | A held bill gets its number when it is created. Deleting a held bill sets DISCARDED with a reason; the row and number stay. |
| BillLine | bill_id, item_id, name (snapshot), qty, unit_price, original_price (set when changed), line_total, cost_at_sale | |
| Customer | name, phone, address, credit_limit, credit_days, can_buy_on_credit | |
| CustomerPayment + CustomerPaymentAlloc | request_id (unique, so a retry never takes a payment twice), customer_id, amount, method CASH/CARD/BANK, into_drawer, day_id, user_id, status ACTIVE/CANCELLED, cancelled_by, cancelled_at, cancel_reason; alloc: bill_id, amount | Allocated oldest bill first. |
| Supplier | name, phone, address, credit_days, supplies, is_active | |
| PurchaseOrder + PoLine | po_no, supplier_id, expected_date, status DRAFT/SENT/PART_RECEIVED/RECEIVED; line: item_id, qty, expected_cost | |
| Grn + GrnLine | request_id (unique, so a retry never receives twice), grn_no, supplier_id, po_id, invoice_no, received_date, day_id, total, status ACTIVE/CANCELLED, cancelled_by, cancelled_at, cancel_reason; line: item_id, qty, unit_cost, line_total (what was paid; for cartons it may differ from qty x unit_cost by the rounding), expiry_date | |
| SupplierBill | kind GRN/OPENING, grn_id (null for OPENING), supplier_id, amount, paid_amount, owed_from, due_date, note, status UNPAID/PARTIAL/PAID/CANCELLED | One per GRN, or an opening balance. |
| SupplierPayment + SupplierPaymentAlloc | request_id (unique, so a retry never pays twice), supplier_id, amount, method CASH/BANK/CHEQUE, cheque_no, cheque_date, from_drawer, day_id, user_id, status ACTIVE/CANCELLED, cancelled_by, cancelled_at, cancel_reason | |
| CashMove | request_id, day_id, direction IN/OUT, reason CHANGE/ICE/TRANSPORT/PAYMENT_CANCELLED/OTHER, amount, note, user_id | Cash in and cash out. |
| Reconcile + ReconcileLine | day_id, whole_used, parts_made, loss_kg, loss_pct, loss_value, override_by, override_reason, replaced_at; line: item_id, system_qty, weighed_qty, diff, cost_before, cost_per_kg | One current per day (`replaced_at` null). A redo keeps the old row. |
| ActivityLog | at, user_id, action, summary, details JSON, allowed_by, entity_id | Written for the events listed in business logic section 3, and every owner override. `details.changes` is `[{ label, from, to }]`; `entity_id` is the item, customer, supplier or user. |

Notifications have no table. They are computed by one query endpoint and polled every 5 minutes, as in CrediFlow. The screen also asks again after a save. The owner is also told when no backup folder is set.

## 7. Auth, permissions and the owner PIN

**Login**
- The login screen shows only a PIN keypad (changed on 2026-12-25; before that it showed user tiles). The PIN alone says who it is, and no endpoint gives names before login.
- The PIN is 4 digits, stored as a bcrypt hash. No two people can have the same one, also not someone who left.
- 5 wrong PINs within 5 minutes stop the login screen on all computers until the oldest is 5 minutes old. A right PIN does not clear the count.
- Login returns a 15-minute JWT access token and a refresh token kept as a hash in the database, as in CrediFlow. A login lasts up to 16 hours.
- **Switch user** logs out to the PIN screen. Bills are recorded under whoever is logged in.
- No auto-lock on idle *(call: add later if wanted)*.

**Starting the day**
- If no day is OPEN, the first login after the last close must open one.
- Opening cash is pre-filled from the previous day's `cash_left`.
- Opening cash is entered once per day, not at every change of cashier *(call)*. Cash is counted per day, not per shift.
- If the OPEN day's date is before today, the bell shows "yesterday was not closed".

**Permission keys** (fixed list in `backend/src/logic/permissions.js`; the 19 ticks in the Figma "Users and permissions" screen, plus `stock.grn_cancel` and `money.payment_cancel`)
- `billing.sell`, `billing.credit`, `billing.discount`, `billing.over_limit`, `billing.cancel`, `billing.change_price`
- `stock.grn`, `stock.grn_cancel`, `stock.wastage`, `stock.reconcile`, `stock.adjust`, `stock.po`
- `money.customer_payment`, `money.cash_out` (covers cash in too), `money.supplier_payment`, `money.payment_cancel`, `money.close_day`
- `master.items`, `master.parties`, `reports.view`

`reports.view` also covers cost prices and profit. The Cashier preset is the business logic table.

**Page access (added 2026-12-25).** `backend/src/middleware/pages.js` runs on every request after login and lists which pages may use each route. A route that is not listed is for the owner only, so a new route is closed until it is added there. The answer is 403 `PAGE_NOT_ALLOWED` or `OWNER_ONLY`, and the owner PIN does not lift it. Reports has no page key: it follows `reports.view`. The front end hides the same pages with `canOpen` in `frontend/src/lib/permissions.js`.

**History.** `GET /api/activity?area&userId&from&to&record&recordId&before` (owner only), newest first, 100 at a time.

**Owner PIN override**
1. A route or service that needs a permission the user lacks answers **403** with `{ code: "NEEDS_OWNER_PIN", action: "<key>", summary: "<what will happen>" }`.
2. The client opens the owner PIN popup with that summary.
3. The popup posts `POST /api/auth/override { action, pin }`. The server checks the PIN against any active OWNER. On success it returns a one-time token that:
   - is valid for 60 seconds
   - is bound to that action and the acting user
   - is kept in memory *(call: single process, so a restart just voids pending tokens)*
4. The client retries the original request with the header `X-Override-Token`.
5. The permission middleware accepts the token, uses it up, and writes an ActivityLog row with `allowed_by`.

**Limit-type checks** go through the same 403 response:
- discount above `discount_limit_pct`
- a credit bill past the customer's limit
- cutting loss at or above `normal_loss_pct + loss_pin_points`
- a reconcile with a negative loss, or more whole chicken weighed than in the system
- closing the day

Wrong owner PINs in this popup are counted per owner: 5 wrong tries lock it for 5 minutes. The owner can still log in.

## 8. Core rules as code

Each of these lives in `backend/src/logic/` as a pure function, so each can be tested without a database.

**Weight from amount**
- `qty = round(amount / price, 3)` and `line_total = round(qty × price, 2)`.
- The line may differ from the typed amount by less than a rupee. Bill rounding absorbs it on a single-line bill.

**Bill rounding.** `total = round(subtotal − discount, 0)`, half up, for every method. `rounding = total − (subtotal − discount)` is stored, so reports still add up.

**Selling**
- Stock moves when a bill is **paid**, not while it is held *(call)*.
- Each paid line inserts a SALE movement and decrements `stock_qty`, even below zero.
- For items that track expiry, the sale takes from batches in earliest-expiry order. If the batches run out, the rest of the sale is still allowed; only `stock_qty` goes negative.

**Cancelling a bill**
- Allowed only if the bill is PAID and in the OPEN day.
- Writes CANCEL movements back.
- For a credit bill, reduces what the customer owes. A credit bill that already has payments allocated cannot be cancelled until those payments are cancelled; the screen says so *(call)*.

**Discount** is per bill, not per line *(call; the Figma bill shows one discount row)*.

**Credit bills**
- `credit_amount = total − paid_now`. The paid-now part is always cash *(call)*.
- `due_date = bill date + customer.credit_days`.
- Warn at 80% of the credit limit. Above 100% needs `billing.over_limit` or the owner PIN.

**Payments (customer and supplier)** are allocated oldest bill first, and the status recalculates as UNPAID, PARTIAL or PAID.
- `from_drawer` applies only to supplier payments made in CASH.

**Prices and tax.** Selling prices are final. There are no tax lines on receipts or reports (owner's decision: no VAT or tax features).

**Opening balances** (business logic section 7a)
- A customer opening balance is a Bill with `kind = OPENING`. It has:
  - no lines and no bill number
  - no day
  - `method = CREDIT`, with `credit_amount` equal to the amount
  - `due_date = owed_from + credit_days`
- A supplier opening balance is a SupplierBill with `kind = OPENING`.
- Both are allocated by payments exactly like normal bills, and count towards limits and overdue alerts.
- Every sales, cash, profit and stock query filters to `kind = SALE` / `kind = GRN`. Opening balances never reach the day's figures.
- Edit and delete:
  - The amount cannot go below what has been paid.
  - An entry cannot be deleted once any payment is allocated to it.
  - Every change writes an ActivityLog row.
  - Needs `master.parties`. Others are refused, not asked for the owner PIN.
  - Deleting marks the entry CANCELLED, because a cancelled payment may still point at it.
- Credit sales set `owed_from` to the business day, so sales and opening balances share one oldest-first order.

**First day.** Opening stock is entered with the Stock count screen *(call)*.

**GRN**, all in one transaction:
1. GRN movements.
2. A batch per line for items that track expiry.
3. `cost_price` set to the latest unit cost.
4. A SupplierBill due on `received_date + supplier.credit_days`.
5. PO status updated. The screen warns before saving if any line came short.

Orders, deliveries and supplier bills show costs, so only people who can receive goods, order, pay suppliers or see reports can open them.

**Cancel a GRN** (business logic section 8a), all in one transaction:
1. Refused while its SupplierBill has any payment allocated; the message says to cancel the payment first.
2. GRN_CANCEL movements on the **open** day take the stock back out, even below zero.
3. The stock comes out of the delivery's own batches first, then stock without a date, then whatever expires first.
4. `cost_price` goes back to the newest ACTIVE GRN line for the item. If there is none, it stays.
5. The SupplierBill becomes CANCELLED and the PO's received quantities are recalculated.
6. If any item was reconciled or counted since the delivery, the response lists it, and the screen sends the user to redo the reconcile (same day) or do a stock count (later day).

**Cancel a payment** (customer or supplier), in one transaction:
- The payment becomes CANCELLED, its allocations stop counting, and the bills' paid amounts and statuses are recalculated.
- Taken in the open day: expected cash ignores it. No CashMove.
- Taken in a closed day, in drawer cash: the screen asks whether cash is moving now. If yes, write a CashMove with reason PAYMENT_CANCELLED (OUT for a customer payment, IN for a supplier payment). If no, today's cash is untouched.
- When a payment is entered again and its cash was counted on an earlier day, `into_drawer` / `from_drawer` is false.

Both write an ActivityLog row and never touch a closed day's stored figures.

**Reconcile** (business logic section 5)
- Every chicken item needs a weight; 0 means none is left. When the weights do not add up, part costs stay as they are.
- `used = whole.stock_qty − weighed_whole`
- `made[i] = weighed[i] − part[i].stock_qty`
- `loss = used − Σ made`
- `loss_pct = loss ÷ used`. When `used` is zero there is no percentage and no limit check.
- Negative `loss` or negative `used` shows "Check your weights. Did you forget a delivery?" It can still be saved with the owner PIN and a reason, so the day can always be closed.
- Loss from `normal_loss_pct + loss_warn_points` warns; from `normal_loss_pct + loss_pin_points` needs the owner PIN.
- Saving, in one transaction, writes:
  - a RECONCILE movement of `+made[i]` on each part
  - when `loss ≥ 0`: a RECONCILE movement of `−Σ made` on the whole chicken, then a WASTAGE movement of `−loss` on it (reason "cutting loss")
  - when `loss < 0`: a RECONCILE movement of `−used` on the whole chicken and no WASTAGE movement
  - Either way every chicken item's `stock_qty` ends equal to its weighed value. Assert this before committing.
  - `cost_per_kg[i] = sell_price[i] × (whole.cost_price × used) ÷ Σ (made × sell_price)`, over parts with `made > 0`. If `used` or that sum is not above zero, costs stay as they were.
  - that cost back-filled into `cost_at_sale` on the day's sale lines of those parts, and the parts' `cost_price` updated *(call: so profit for the day uses the real part cost)*
- Part cost already carries the cutting loss. Profit reports must not subtract "cutting loss" WASTAGE again; other wastage is subtracted.
- **Redo**, until the day closes: write opposite movements for the old reconcile, restore each part's `cost_before` (item and the day's sale lines), mark it replaced, then save the new one. All in one transaction. Chicken sold after the reconcile is still allowed, and it is picked up by the next day's reconcile through the ledger *(call)*.

**Expected cash** is:

```
opening_cash
+ Σ cash bills (total)
+ Σ paid_now on credit bills
+ Σ customer payments with into_drawer
+ Σ cash moves IN
− Σ cash moves OUT
− Σ supplier payments with from_drawer
```

Payments cancelled in the open day are left out. `into_drawer` is only ever true for CASH.

Cancelled bills count nowhere, because their cash went straight back to the customer.

**Day close**, in this order:
1. Reconcile done (required).
2. No HELD bills (required: release or pay them first).
3. Cash counted by denomination. The API does not return expected cash for the open day until a count is saved. The first count is kept in `first_counted_cash`; recounts are logged. If cash moves after the count, it must be counted again before closing.
4. The difference is always stored. A reason is required when it is more than `cash_diff_limit` either way.
5. `cash_left` entered.
6. Close needs `money.close_day` or the owner PIN.

Closing locks the day: no edits to its bills, payments or movements after that. The day report prints on 80mm paper. The backup then runs (section 10).

**Bill numbers** run continuously and never reset *(call)*. GRN, PO and payment numbers each have their own sequence.

## 9. Client

**Screens.** One route per Figma screen group: Login, Home, Billing, Bills, Items (list, daily prices, categories), Stock (on hand, wastage, count), Buying (POs, GRN), Suppliers, Customers, Day end (reconcile → count and close), Reports, Settings (shop, staff, history), for the owner only. The Backup tab in Settings shows the folder, the last result and a "Back up now" button (OWNER only).

**Added on 2026-12-24, on existing screens:** Cancel on a GRN and on a payment (with reason), a cash in/out switch on the cash popup, "Redo" on the reconcile, a hidden expected cash until the count is saved, and the loss and cash limits in shop settings.

**Opening balances page.** This one screen is not in Figma.
- It is a list page with Customers and Suppliers tabs and add, edit and delete in a side panel, following the Customers screen pattern.
- It is reached from an "Opening balances" button on the Customers and Suppliers screens.

**Design tokens.** Figma's `Color/Light`, `Space` and `Radius` variables become CSS variables in Tailwind's theme. shadcn components are restyled to match (Button, Input, Select, Tabs, Dialog, Checkbox, Badge). Figma is the reference for spacing and type.

**Keyboard shortcuts on Billing**

| Key | Action |
|---|---|
| F2 | search |
| F4 | weigh |
| F8 | customer |
| F9 | pay |
| Esc | close popup |
| Enter | confirm |

**Barcode scanner.** It types into the search box and ends with Enter. An exact barcode match adds the item immediately. A kg item opens the weigh popup.

**Next customer.** After a sale, the bill clears and focus returns to search.

**Owner PIN.** One shared popup and one axios interceptor implement the 403 → PIN → retry loop for every screen.

**Receipts and day reports.** These are print-only routes rendered in a hidden iframe with `@page { size: 80mm auto }`. Purchase orders print on the same printer *(call: no A4)*.

**Photos.** Added on the item form. The browser shrinks them to 480px JPEG, and they are stored in PostgreSQL, so the database backup includes them. Served without a login at `/photos/:id`.

## 10. Logging and validation

**zod**
- Every request body and query is validated by the `validate` middleware, using schemas from `backend/src/logic/`. The backend is the authority.
- Forms check the basics for quick feedback and show the backend's message for anything else.
- Environment variables are validated at boot.

**winston**
- Writes JSON to the console while hosted; the host collects it. The rotated log file comes with the shop PC setup.
- Logs all errors (with request id and user id), every owner override, and every day open and close.

**Backup** (owner's decision, 2026-12-24; replaces the 2026-12-22 deferral)
- After a day close commits, the server runs `pg_dump -Fc` to `backup_dir`, a USB drive.
- Write to a temporary name and rename when complete. Only then delete database copies beyond the newest 30.
- A failure never undoes or blocks the close. It sets `last_backup_error`, is logged, and shows in the bell until a backup succeeds.
- `npm run restore -- "<file>" <new database>` restores a chosen copy, always into a new database. A restore into a spare database is tested at install.
- The copy holds customer names, phones and debts, so the owner guide says to keep the USB drive safe.

## 11. Testing

- **Logic.** `node --test` on `backend/src/logic/*`, with one test file per rule:
  - reconcile, including the business-logic example (10 kg → 0.4 kg loss, whole chicken ends at 4.4), a negative loss, and nothing used
  - part cost shared by selling price (adds back up to the cost of the chicken used)
  - bill rounding
  - FEFO
  - oldest-first allocation
  - expected cash
  - weight from amount
- **Mini business.** `test/business.test.js` runs a shop for five days through the API and keeps separate books. Stock, costs, cash, debts and reports must match them every evening.
- **API.** For each module, one smoke script against a throwaway database that runs the happy path end to end: open day → sell → GRN → reconcile → redo reconcile → close. Buying also covers cancelling a paid GRN (refused), then its payment, then the GRN.
- No UI test framework. Each phase is checked by hand against its Figma screens.

## 12. Build order

Each phase ends usable and checked against its Figma screens.

1. **Foundation:** repo, Prisma schema, seed (owner, two cashiers, categories, the 18 demo items), PIN login, open day, permission middleware, owner PIN override, activity log, app shell and rail.
2. **Master data:** items (photos, ticks, daily prices, categories), suppliers, customers, users and permissions, shop settings.
3. **Billing:** counter, weigh popup, hold and recall, cash/card/credit payments with paid-now, receipt printing, past bills, reprint, cancel.
4. **Stock:** stock on hand, wastage, stock count and adjust, expiry batches and FEFO.
5. **Buying:** purchase orders, GRN, supplier bills, supplier payments (cash from drawer, bank, cheque), cancelling GRNs and supplier payments.
6. **Credit customers:** payments with oldest-first allocation, cancelling payments, statements, and the opening balances page (customers and suppliers).
7. **Day end:** reconcile and redo, hidden cash count, close, day report, cash in and out, backup.
8. **Home and bell:** dashboard figures, notifications.
9. **Reports:** the list in business logic section 11. They can be read with no day open. Profit = sales − cost − wastage, without cutting loss.
10. **Install:** NSSM service, Chrome kiosk shortcut, printer and drawer check, backup and restore test, `update.ps1`, a short owner guide.

## 13. Left to the builder

- Exact Prisma field names and indexes beyond those named here.
- Component breakdown inside each screen.
- Report query shapes.
- Seed data details.
- Wording of error messages, which must name the problem and the fix.
