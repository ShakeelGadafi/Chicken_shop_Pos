# Chicken Shop POS: Build Design

**Date:** 2026-12-22
**Status:** approved by the owner 2026-12-22 (backup deferred)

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
- **Server:** Node 22 LTS, Express 5, Prisma 5, PostgreSQL 16, zod, winston, bcrypt, jsonwebtoken, multer, express-rate-limit, helmet.
- **Modules:** both apps use ES modules *(call)*, so client and server share one set of zod schemas from `shared/`. CrediFlow is CommonJS; this is the one deliberate difference.
- **Fonts:** self-hosted through `@fontsource` packages (DM Sans, Cascadia Mono), so nothing loads from the web.

## 4. Repository layout

```
client/            React app (Vite). Build output: client/dist
server/
  prisma/          schema.prisma, migrations, seed.js
  src/
    app.js         express app: helmet, json, /api routes, static client/dist, /uploads
    server.js      listen on 127.0.0.1:4000
    config/        prisma.js, logger.js (winston), env.js (zod-validated env)
    middleware/    auth, permission (with owner override), validate (zod), error
    routes/ controllers/ services/   same layering as CrediFlow, one file per module
    logic/         pure functions with no DB: reconcile math, FEFO, oldest-first
                   allocation, expected cash, weight-from-amount (unit tested)
  uploads/items/   item photos (multer)
shared/            zod schemas + constants (permission keys, enums) used by both sides
scripts/           install-service.ps1, start-kiosk.bat
docs/
```

## 5. How it runs on the shop PC

- **PostgreSQL 16** is installed as a Windows service. The database is `chicken_pos`.
- **The server** is installed as a Windows service with NSSM *(call)*, so it starts at boot and restarts if it crashes. It listens on `127.0.0.1:4000` only, so nothing outside the PC can reach it.
- **Chrome** starts from a shortcut in the Windows Startup folder:
  `chrome.exe --kiosk --kiosk-printing http://localhost:4000`
  - `--kiosk-printing` sends `window.print()` straight to the Windows default printer with no dialog.
  - The 80mm printer must be the Windows default printer.
- **Cash drawer.** It is plugged into the printer. The printer driver's "open drawer" option is turned on, so the drawer opens on every receipt.
  - If the shop's printer driver cannot do this, the fallback is approach C for the drawer pulse only.
  - This is checked at install, not in code.
- **Updates.** Pull the code, run `npm run build`, `npx prisma migrate deploy`, then restart the service. A `scripts/update.ps1` does all of these.

## 6. Data model (Prisma, PostgreSQL)

**Rules for all tables**
- Money is `Decimal(12,2)`. Weights and quantities are `Decimal(12,3)`. Never JavaScript floats: use `Prisma.Decimal` in services and send strings over JSON.
- Ids are `Int` autoincrement *(call: CrediFlow's BigInt ids caused JSON pain)*.
- Every row records `created_at`. Every user action records `user_id`.
- The time zone is Asia/Colombo. The **business date comes from the open day**, not the clock.

| Model | Key fields | Notes |
|---|---|---|
| User | name, pin_hash, role OWNER/CASHIER, permissions `String[]`, discount_limit_pct, is_active, failed_pins, locked_until | OWNER bypasses permission checks. `role` only sets the preset ticks. |
| Settings | single row: shop name, address, phone, receipt_footer, print_after_sale, open_drawer_after_cash, whole_chicken_item_id | |
| Category | name, sort | |
| Item | name, category_id, unit KG/EACH/PACK/BOTTLE, sell_price, cost_price, barcode (unique, nullable), low_stock_level, chicken_role WHOLE/PART/null, track_expiry, photo_path, is_active, **stock_qty** | `stock_qty` is a cached balance, updated in the same transaction as each movement. Only one active item may have `chicken_role = WHOLE`. |
| StockMovement | item_id, qty (signed), type GRN/SALE/CANCEL/WASTAGE/RECONCILE/ADJUST, reason, ref_type, ref_id, unit_cost, day_id, user_id | The ledger. `stock_qty` must always equal the sum of `qty`. |
| Batch | item_id, grn_line_id, expiry_date, qty_in, qty_left | Only for items that track expiry. |
| Day | business_date, status OPEN/CLOSED, opening_cash, opened_by, closed_by, expected_cash, counted_cash, denominations JSON, difference, difference_reason, cash_left | A partial unique index allows only one OPEN day. |
| Bill | kind SALE/OPENING, bill_no (unique, from a sequence; null for OPENING), day_id (null for OPENING), status HELD/PAID/CANCELLED, customer_id, subtotal, discount, total, method CASH/CARD/CREDIT, cash_received, change_given, paid_now, credit_amount, credit_paid, credit_status UNPAID/PARTIAL/PAID, due_date, created_by, cancelled_by, cancel_reason | A held bill gets its number when it is created. |
| BillLine | bill_id, item_id, name (snapshot), qty, unit_price, original_price (set when changed), line_total, cost_at_sale | |
| Customer | name, phone, address, credit_limit, credit_days, can_buy_on_credit | |
| CustomerPayment + CustomerPaymentAlloc | customer_id, amount, method CASH/CARD/BANK, day_id, user_id; alloc: bill_id, amount | Allocated oldest bill first. |
| Supplier | name, phone, address, credit_days, supplies, is_active | |
| PurchaseOrder + PoLine | po_no, supplier_id, status DRAFT/SENT/PART_RECEIVED/RECEIVED; line: item_id, qty, expected_cost | |
| Grn + GrnLine | grn_no, supplier_id, po_id, invoice_no, day_id, total; line: item_id, qty, unit_cost, expiry_date | |
| SupplierBill | kind GRN/OPENING, grn_id (null for OPENING), supplier_id, amount, paid_amount, owed_from, due_date, note, status | One per GRN, or an opening balance. |
| SupplierPayment + SupplierPaymentAlloc | supplier_id, amount, method CASH/BANK/CHEQUE, cheque_no, cheque_date, from_drawer, day_id, user_id | |
| CashOut | day_id, reason ICE/TRANSPORT/OTHER, amount, note, user_id | |
| Reconcile + ReconcileLine | day_id, whole_used, parts_made, loss_kg, loss_pct, loss_value, part_cost_per_kg, override_by; line: item_id, system_qty, weighed_qty, diff | One per day. |
| ActivityLog | at, user_id, action, summary, details JSON, allowed_by | Written for the events listed in business logic section 3, and every owner override. |

Notifications have no table. They are computed by one query endpoint and polled every 5 minutes, as in CrediFlow.

## 7. Auth, permissions and the owner PIN

**Login**
- The login screen shows user tiles and a PIN keypad (Figma "Login · Start shift").
- The PIN is 4 digits, stored as a bcrypt hash.
- 5 wrong tries lock that user for 5 minutes *(call)*.
- Login returns a JWT access token. The refresh token works as in CrediFlow; reuse its code.
- **Switch user** logs out to the PIN screen. Bills are recorded under whoever is logged in.
- No auto-lock on idle *(call: add later if wanted)*.

**Starting the day**
- If no day is OPEN, the first login after the last close must open one.
- Opening cash is pre-filled from the previous day's `cash_left`.
- Opening cash is entered once per day, not at every change of cashier *(call)*. Cash is counted per day, not per shift.
- If the OPEN day's date is before today, the bell shows "yesterday was not closed".

**Permission keys** (fixed list in `shared/permissions.js`; these are the 19 ticks in the Figma "Users and permissions" screen)
- `billing.sell`, `billing.credit`, `billing.discount`, `billing.over_limit`, `billing.cancel`, `billing.change_price`
- `stock.grn`, `stock.wastage`, `stock.reconcile`, `stock.adjust`, `stock.po`
- `money.customer_payment`, `money.cash_out`, `money.supplier_payment`, `money.close_day`
- `master.items`, `master.parties`, `master.users`, `reports.view`

`reports.view` also covers cost prices and profit. The Cashier preset is the business logic table.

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
- cutting loss above 15%
- closing the day

The same lockout counter applies to wrong owner PINs.

## 8. Core rules as code

Each of these lives in `server/src/logic/` as a pure function, so each can be tested without a database.

**Weight from amount**
- `qty = round(amount / price, 3)` and `line_total = round(qty × price, 2)`.
- The shown total may differ from the typed amount by a few cents *(call)*.

**Selling**
- Stock moves when a bill is **paid**, not while it is held *(call)*.
- Each paid line inserts a SALE movement and decrements `stock_qty`, even below zero.
- For items that track expiry, the sale takes from batches in earliest-expiry order. If the batches run out, the rest of the sale is still allowed; only `stock_qty` goes negative.

**Cancelling a bill**
- Allowed only if the bill is PAID and in the OPEN day.
- Writes CANCEL movements back.
- For a credit bill, reduces what the customer owes. A credit bill that already has payments allocated cannot be cancelled; the screen says so *(call)*.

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
  - Needs `master.parties`.

**First day.** Opening stock is entered with the Stock count screen *(call)*.

**GRN**, all in one transaction:
1. GRN movements.
2. A batch per line for items that track expiry.
3. `cost_price` set to the latest unit cost.
4. A SupplierBill due on `received date + supplier.credit_days`.
5. PO status updated, with a warning if any line came short.

**Reconcile** (business logic section 5)
- `used = whole.stock_qty − weighed_whole`
- `made[i] = weighed[i] − part[i].stock_qty`
- `loss = used − Σ made`
- Negative loss is refused with "check your weights". Loss above 15% needs the owner PIN.
- Saving, in one transaction, writes:
  - RECONCILE movements that set every chicken item's `stock_qty` to its weighed value
  - a WASTAGE movement for the loss (reason "cutting loss")
  - `part_cost_per_kg = whole.cost_price × used ÷ Σ made`
  - that cost back-filled into `cost_at_sale` on the day's sale lines of chicken parts, and the parts' `cost_price` updated *(call: so profit for the day uses the real part cost)*
- One reconcile per day. Chicken sold after the reconcile is still allowed, and it is picked up by the next day's reconcile through the ledger *(call)*.

**Expected cash** is:

```
opening_cash
+ Σ cash bills (total)
+ Σ paid_now on credit bills
+ Σ customer payments in cash
− Σ cash outs
− Σ supplier payments with from_drawer
```

Cancelled bills count nowhere, because their cash went straight back to the customer.

**Day close**, in this order:
1. Reconcile done (required).
2. No HELD bills (required: release or pay them first).
3. Cash counted by denomination.
4. Difference reason required when the difference is not zero.
5. `cash_left` entered.
6. Close needs `money.close_day` or the owner PIN.

Closing locks the day: no edits to its bills, payments or movements after that. The day report prints on 80mm paper.

**Bill numbers** run continuously and never reset *(call)*. GRN, PO and payment numbers each have their own sequence.

## 9. Client

**Screens.** One route per Figma screen group: Login, Home, Billing, Bills, Items (list, daily prices, categories), Stock (on hand, wastage, count), Buying (POs, GRN), Suppliers, Customers, Day end (reconcile → count and close), Reports, Settings (shop, users and permissions, activity log). The Backup tab drawn in Figma is not built yet.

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

**Photos.** Uploaded from the item form, resized on upload to 400px *(call: sharp is not needed; the browser canvas does it before upload)*.

## 10. Logging and validation

**zod**
- Every request body and query is validated by the `validate` middleware, using schemas from `shared/`.
- Forms use the same schemas through react-hook-form, as shadcn's form does.
- Environment variables are validated at boot.

**winston**
- Writes JSON to `server/logs/app.log`, rotated by size with winston's built-in `maxsize` / `maxFiles`. No extra rotate package.
- Logs all errors (with request id and user id), every owner override, and every day open and close.

**Backup is deferred** (owner's decision, 2026-12-22). Nothing in this build schedules or runs backups.

## 11. Testing

- **Logic.** `node --test` on `server/src/logic/*`, with one test file per rule:
  - reconcile, including the business-logic example (10 kg → 0.4 kg loss)
  - FEFO
  - oldest-first allocation
  - expected cash
  - weight from amount
- **API.** For each module, one smoke script against a throwaway database that runs the happy path end to end: open day → sell → GRN → reconcile → close.
- No UI test framework. Each phase is checked by hand against its Figma screens.

## 12. Build order

Each phase ends usable and checked against its Figma screens.

1. **Foundation:** repo, Prisma schema, seed (owner, two cashiers, categories, the 18 demo items), PIN login, open day, permission middleware, owner PIN override, activity log, app shell and rail.
2. **Master data:** items (photos, ticks, daily prices, categories), suppliers, customers, users and permissions, shop settings.
3. **Billing:** counter, weigh popup, hold and recall, cash/card/credit payments with paid-now, receipt printing, past bills, reprint, cancel.
4. **Stock:** stock on hand, wastage, stock count and adjust, expiry batches and FEFO.
5. **Buying:** purchase orders, GRN, supplier bills, supplier payments (cash from drawer, bank, cheque).
6. **Credit customers:** payments with oldest-first allocation, statements, and the opening balances page (customers and suppliers).
7. **Day end:** reconcile, cash count, close, day report, cash out.
8. **Home and bell:** dashboard figures, notifications.
9. **Reports:** the list in business logic section 11.
10. **Install:** NSSM service, Chrome kiosk shortcut, printer and drawer check, `update.ps1`, a short owner guide.

## 13. Left to the builder

- Exact Prisma field names and indexes beyond those named here.
- Component breakdown inside each screen.
- Report query shapes.
- Seed data details.
- Wording of error messages, which must name the problem and the fix.
