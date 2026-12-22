# Chicken Shop POS: Business Logic

Agreed with the shop on 2026-12-20. Screens are on the Figma page **"Chicken Shop POS"** in the file "CrediFlow — Back Office Redesign".

Rules we picked ourselves (not said by the shop) are listed at the end under **Assumptions to confirm**.

---

## 1. The shop

- One computer and one counter. Billing and cashier are on the same screen.
- An owner and a few cashiers. Each person logs in with their own PIN.
- They sell chicken (whole chicken and cut parts) and groceries. Money is in Rs.
- No SMS and no WhatsApp. All reminders appear in the app's bell.

## 2. Master data (set up before selling)

| Master | What it holds |
|---|---|
| **Items** | Name, photo, category, sold by (kg or unit), selling price, cost price, barcode (optional), low-stock level. Two ticks: **Chicken part** (made by cutting whole chicken) and **Track expiry** (groceries) |
| **Categories** | Chicken, Frozen, Grocery. The owner can add more |
| **Suppliers** | Name, phone, address, credit days (e.g. 30) |
| **Credit customers** | Name, phone, address, credit limit, credit days |
| **Users** | Name, PIN, active or not, and what they are allowed to do (section 3) |
| **Shop settings** | Shop name, address, phone, receipt footer, printer, opening cash amount |

Units (kg, each, pack, bottle) and wastage reasons (cutting loss, spoiled, expired, damaged, other) are fixed lists, not master data.

## 3. Users and permissions

Permissions are set **per user** as a list of ticks. When adding a user there are two shortcuts: **Owner** (everything ticked) and **Cashier** (the basics ticked). The owner can change any tick afterwards.

| Area | Permission | Cashier default |
|---|---|---|
| Billing | Sell, hold a bill, reprint | Yes |
| | Sell on credit | Yes |
| | Give a discount (up to a set %) | Yes, up to 2% |
| | Sell past a customer's credit limit | No |
| | Cancel a bill | No |
| | Change a price on a bill | No |
| Stock | Receive goods (GRN), record wastage | Yes |
| | Do the day-end chicken reconcile | Yes |
| | Adjust stock, make purchase orders | No |
| Money | Take a payment from a credit customer | Yes |
| | Cash out of the drawer (ice, transport) | Yes |
| | Pay a supplier, close the day | No |
| Master data | Edit items and prices, customers, suppliers, users | No |
| Reports | See reports, cost prices and profit | No |

**Owner PIN override (decided).** If a cashier tries something they are not allowed to do, a popup asks for the owner's PIN right there. A correct PIN allows **that one action only**. The cashier stays logged in, and the override is written to the activity log.

**Activity log.** Every bill, payment and stock change records who did it and when. These also go into an activity log the owner can read:
- cancelling a bill
- changing a price
- adjusting stock
- using the owner PIN

## 4. Stock rules

- Stock is tracked in kg (3 decimals, so to the gram) or in units.
- Stock only changes through these events. Each one is saved as a stock movement with the user and the time.

| Event | Effect on stock |
|---|---|
| Delivery (GRN) | + |
| Sale | − |
| Cancelled bill | + (goes back) |
| Wastage | − |
| Day-end reconcile | Whole chicken −, parts +, the loss is saved as wastage |
| Stock count or adjustment | + or −, with a reason (needs permission) |

- **A sale is never blocked.** Stock can go below zero.
  - For chicken parts that is normal until the day-end reconcile.
  - For a grocery it means a mistake, so it shows on the dashboard.
- **Expiry dates are kept only for items with Track expiry ticked.**
  - Each delivery line records how many came in and their expiry date.
  - A sale takes from the stock that expires first, automatically.
  - The bell warns 7 days before something expires, and again once it has expired.

## 5. Chicken: buying, selling and the day-end reconcile

**Buying.** Whole chicken comes in through a GRN, by kg, at a cost per kg. Ready-cut parts can also come in on a GRN.

**Selling.**
- A whole chicken sold as it is comes off the whole chicken stock.
- A part (breast, leg and so on) comes off that part's stock. The part is cut on the spot, so its stock goes below zero.

**Day-end reconcile.** Staff weigh only two things:
1. The **uncut chicken left**.
2. **Each leftover part** on the counter.

The system works out the rest:

```
Whole chicken used = whole stock in system − uncut chicken weighed
Each part made     = part weighed − part stock in system   (that stock may be below zero)
Cutting loss       = whole chicken used − all parts made
```

**Example**

| Step | Figures |
|---|---|
| Opening | 10 kg whole chicken |
| Sold during the day | 1.6 kg as whole chicken, 1.0 kg breast, 0.5 kg leg |
| System stock at night | whole 8.4, breast −1.0, leg −0.5 |
| Staff weigh | uncut chicken 4.4; leftover leg 0.6, wings 0.8, back 0.7 |
| Whole chicken used | 8.4 − 4.4 = **4.0 kg** |
| Parts made | breast 1.0 + leg 1.1 + wings 0.8 + back 0.7 = **3.6 kg** |
| Cutting loss | 4.0 − 3.6 = **0.4 kg (10%)**, saved as wastage with reason "cutting loss" |
| Stock after saving | whole 4.4, breast 0, leg 0.6, wings 0.8, back 0.7 (leftovers carry over to the next day) |

**Checks before saving**
- If the loss comes out negative (more parts than chicken used), show "check your weights".
- If the loss is above 15%, show a warning. Saving then needs the owner PIN.

**Profit.** The cost of the whole chicken used is shared across the parts by weight, so every part made that day gets the same cost per kg.

## 6. Billing and cashier (one screen)

- Products appear as photo tiles with a search box.
- **Weighing.** The cashier types the weight, or types an amount (e.g. "Rs. 1,000 worth") and the system works out the weight.
- The price comes from the item. Changing it needs permission or the owner PIN.
- **Paying**

| Method | What happens |
|---|---|
| Cash | Money received is entered, the change is shown, the drawer opens |
| Card | Recorded as card |
| Credit | Pick a customer. A **Paid now** box allows part now and the rest on credit (e.g. "Rs. 2,000 now, rest on credit") |

- **Credit limit.** A warning shows at 80% of the customer's credit limit. Going over the limit needs permission or the owner PIN.
- **Hold a bill** to serve another customer, then bring it back.
- **Cancel a bill.** Allowed the same day only, before the day is closed. Cancelling:
  - puts the stock back
  - refunds cash
  - reduces what a credit customer owes
- Bill numbers run in order. Receipts print on 80mm paper.

## 7. Credit customers (as in CrediFlow)

- Each credit bill has the amount, how much is paid, how much is left, and a due date (bill date + credit days).
- Status is Unpaid, Part paid or Paid.
- When a customer pays, the money **clears the oldest bills first**. A receipt prints, and a statement can be printed.
- A bill is overdue when its due date has passed and something is still owed. Overdue bills show in the bell and on the dashboard.

## 7a. Opening balances (optional)

Money already owed before the POS started is entered on its own **Opening balances** page. There are two tabs:
- **Customers:** what each customer already owes the shop.
- **Suppliers:** what the shop already owes each supplier.

How it works:
- The owner can add or edit an opening balance **at any time**, not only on day one. Using it at all is optional.
- Each entry has the customer or supplier, the amount, the date it was owed from, and a note. The due date is that date plus the credit days.
- An opening balance behaves like any other unpaid bill:
  - payments clear it, oldest first
  - it counts towards the credit limit
  - it shows as overdue in the bell
- It is **not** a sale. It does not count in daily sales, cash in the drawer or stock.
- Once part of an opening balance has been paid, its amount cannot be lowered below what was paid, and it cannot be deleted.
- Every add, edit and delete is written to the activity log.
- Only users with "edit customers and suppliers" can use the page (the owner by default).

## 8. Suppliers and buying

**Purchase order (PO).** A PO is only a plan. It is printed and does not change stock or money. Status goes Draft → Sent → Part received → Received.

**Delivery (GRN).** Fill it from a PO or enter it directly. Each line has the item, quantity, cost, and expiry date (for items that track expiry). Saving a GRN:
1. Adds the stock.
2. Updates the item's cost to this latest cost.
3. Creates a **supplier bill** with a due date (delivery date + credit days).
4. Shows a warning if anything came short against the PO.

**Paying a supplier**
- Enter the amount and the method: cash, bank, or cheque (with cheque number and date).
- Payments clear the oldest bills first.
- If the cash is taken **out of the drawer**, it reduces the expected cash at day end.

The bell warns when a supplier bill is due in 3 days, due today, or overdue.

## 9. Cash and day end

**Starting a shift.** The user logs in with their PIN and enters the opening cash.

**Cash into the drawer**
- cash sales
- cash paid in by credit customers

**Cash out of the drawer**
- supplier payments taken from the drawer
- small expenses (ice, transport), entered as "cash out" with a reason
- refunds for cancelled bills

**Day end, in order**
1. Reconcile the chicken (section 5).
2. Check held bills, and anything still below zero.
3. Count the cash by notes and coins.
4. Record any shortage or extra, with a reason.
5. Enter how much cash stays in the drawer for tomorrow.
6. **Close the day.** This needs permission or the owner PIN. It locks the day and prints the day report.

Only one day can be open at a time.

## 10. Notifications (bell only)

The bell shows:
- items below zero
- low stock
- items expiring soon, and items that have expired
- supplier bills due soon, due today, or overdue
- credit customers who are overdue or over their limit
- a reminder if yesterday was not closed

Each person sees only the notifications for the areas they have permission for.

## 11. Reports

- Daily sales, split by cash, card and credit
- Sales by item and by category
- Profit (owner only)
- Stock and its value
- Cutting loss over time, and wastage
- What customers owe, and what we owe suppliers
- Day-end history, with each day's cash short or over

## 12. Left out on purpose (can be added later)

- More than one branch or counter
- Returns after the day is closed
- Splitting one bill between card and cash
- Loyalty points, SMS, WhatsApp
- Reading the scale over a cable (the cashier types the weight)
- A full expenses module (only "cash out" with a reason)
- Average cost pricing (we use the last cost)
- Printing barcode labels
- VAT or any other tax. Selling prices are final, and receipts and reports have no tax lines.

---

## Assumptions to confirm

The shop did not specify these, so we chose them. Change any that don't fit.

| Rule | Our choice |
|---|---|
| Permissions | Per user, with Owner and Cashier shortcuts |
| Cashier discount limit | Up to 2% |
| Cutting-loss warning | Above 15% needs the owner PIN |
| Part cost | Shared by weight (every part costs the same per kg that day) |
| Item cost after a GRN | Last cost, not average |
| Credit limit warning | At 80% of the limit |
| Expiry warning | 7 days before |
| Supplier bill warning | 3 days before the due date |
| Units and wastage reasons | Fixed lists, not editable |
