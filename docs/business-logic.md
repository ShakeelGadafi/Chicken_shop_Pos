# Chicken Shop POS: Business Logic

Agreed with the shop on 2026-12-20. Revised by the owner on 2026-12-24 (stuck day, cancelling deliveries and payments, backup, cash and loss controls). Screens are on the Figma page **"Chicken Shop POS"** in the file "CrediFlow — Back Office Redesign".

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
| **Shop settings** | Shop name, address, phone, receipt footer, printer, opening cash amount, normal cutting loss %, cash difference limit, backup folder |

Units (kg, each, pack, bottle) and wastage reasons (cutting loss, spoiled, expired, damaged, other) are fixed lists, not master data.

## 3. Users and permissions

**Only the owner** adds staff, changes them, and sees the history. Nobody else can be given this.

For each person the owner chooses two things:
1. **Which pages they can open:** Home, Billing, Bills, Items, Stock, Buying, Suppliers, Customers, Day end, Reports. A page that is not ticked is not in their menu and cannot be opened, not even with the owner PIN. Settings (shop, staff, history, backup) is always for the owner only.
2. **What they can do on those pages**, as in the table below. Something not ticked asks for the owner PIN.

New staff start with the usual cashier setup: every page except Items, Suppliers and Reports, and the ticks marked Yes below. When someone leaves, untick "Can log in". Their bills and history stay.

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
| | Cancel a delivery | No |
| Money | Take a payment from a credit customer | Yes |
| | Cash in or out of the drawer (change money, ice, transport), also from the Billing page | Yes |
| | Pay a supplier, close the day | No |
| | Cancel a payment (customer or supplier) | No |
| Master data | Edit items and prices, customers, suppliers | No |
| Reports | See reports, cost prices and profit | No |

**Owner PIN override (decided).** If a cashier tries something they are not allowed to do, a popup asks for the owner's PIN right there. A correct PIN allows **that one action only**. The cashier stays logged in, and the override is written to the history.

**History.** The owner can see who did what, when, and who allowed it. For a change it shows the old and the new value. It can be filtered by person, by kind and by date, and each item, customer, supplier and staff member has its own History button. Nobody can change or delete it from the app. It records:
- adding or changing an item, category, customer, supplier, staff member or shop setting
- logging in, opening and closing the day
- orders, deliveries and payments
- cancelling a bill
- changing a price
- counting or adjusting stock
- deleting a held bill
- recording wastage
- cancelling a delivery or a payment
- cash in and cash out
- saving a reconcile with a negative loss, or redoing one
- using the owner PIN

## 4. Stock rules

- Stock is tracked in kg (3 decimals, so to the gram) or in units.
- Stock only changes through these events. Each one is saved as a stock movement with the user and the time.

| Event | Effect on stock |
|---|---|
| Delivery (GRN) | + |
| Sale | − |
| Cancelled bill | + (goes back) |
| Cancelled delivery | − (taken back out) |
| Wastage | − |
| Day-end reconcile | Whole chicken − (parts made), parts +, then whole chicken − (the loss, saved as wastage) |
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
- If the loss comes out negative (more parts than chicken used), or more whole chicken is weighed than the system has, show "Check your weights. Did you forget a delivery?" If the weights are right, the owner PIN and a reason allow the save. No loss is recorded that day.
- The shop sets its **normal cutting loss %** (10% to start). At 3 points above normal, show a warning. At 5 points above, saving needs the owner PIN.
- The reconcile can be **redone until the day is closed**. The new one replaces the old one.

**The loss is taken off once.** In the example, whole chicken goes down by the parts made (3.6 kg) and then by the loss (0.4 kg). It ends at 8.4 − 3.6 − 0.4 = **4.4 kg**, the same as the scale.

**Profit.** The cost of the whole chicken used is shared across the parts made **by selling price**, so breast carries more of the cost than back:

```
Part cost per kg = part selling price × (cost of whole chicken used ÷ total selling value of the parts made)
```

This cost already includes the cutting loss, so profit reports show the loss but do **not** subtract it again.

## 6. Billing and cashier (one screen)

- Products appear as photo tiles with a search box.
- **Weighing.** The cashier types the weight, or types an amount (e.g. "Rs. 1,000 worth") and the system works out the weight.
- The price comes from the item. Changing it needs permission or the owner PIN.
- **The bill total is rounded to the nearest rupee**, for every payment method. "Rs. 1,000 worth" is then charged as Rs. 1,000.
- **Paying**

| Method | What happens |
|---|---|
| Cash | Money received is entered, the change is shown, the drawer opens |
| Card | Recorded as card |
| Credit | Pick a customer. A **Paid now** box allows part now and the rest on credit (e.g. "Rs. 2,000 now, rest on credit") |

- **Credit limit.** A warning shows at 80% of the customer's credit limit. Going over the limit needs permission or the owner PIN.
- **Hold a bill** to serve another customer, then bring it back. Deleting a held bill needs a reason and goes into the activity log.
- **Cancel a bill.** Allowed the same day only, before the day is closed. Cancelling:
  - puts the stock back
  - refunds cash
  - reduces what a credit customer owes
- A credit bill that already has payments against it cannot be cancelled until those payments are cancelled (section 8a).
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

## 8a. Cancelling a delivery or a payment

Both need permission or the owner PIN, and a reason. Nothing is erased: the entry stays, marked Cancelled. A closed day's figures never change. To correct a mistake, cancel the entry and enter it again.

**Cancel a delivery (GRN)**
- Takes the stock back out and cancels its supplier bill.
- The item's cost goes back to the last delivery that still stands.
- If the supplier bill has been paid, even partly, cancel that payment first.
- If the item was reconciled or counted after the delivery, that weight was already right. The app asks for the reconcile to be redone (same day) or a stock count of those items (later day).
- A re-entered delivery keeps its real delivery date, so the due date stays right.

**Cancel a payment (customer or supplier)**, for example a typing mistake or a bounced cheque
- The bills it cleared become unpaid or part paid again.
- Cash payment from today: it simply drops out of today's expected cash.
- Cash payment from a closed day: today's drawer changes only if cash really moves today. The app asks. If the payment is entered again, "already counted on an earlier day" keeps it out of today's cash.

## 9. Cash and day end

**Starting a shift.** The user types their PIN and enters the opening cash. The login screen shows no names: the PIN alone says who it is, so everybody has a different one.

**Cash into the drawer**
- cash sales
- cash paid in by credit customers
- "cash in" with a reason (e.g. change money added by the owner)

**Cash out of the drawer**
- supplier payments taken from the drawer
- small expenses (ice, transport), entered as "cash out" with a reason
- refunds for cancelled bills (same day only, so the sale and its refund cancel out)

**Day end, in order**
1. Reconcile the chicken (section 5).
2. Check held bills, and anything still below zero.
3. Count the cash by notes and coins. **The expected cash stays hidden until the count is entered.** A recount is allowed, but the first count is kept in the activity log.
4. Record any shortage or extra. Every difference is saved. A reason is required only above the cash difference limit (Rs. 50 to start).
5. Enter how much cash stays in the drawer for tomorrow.
6. **Close the day.** This needs permission or the owner PIN. It locks the day and prints the day report.

Only one day can be open at a time.

**Backup.** Closing the day saves a copy of all data to a USB drive and keeps the last 30 copies. If the copy fails, the day still closes and the bell warns until a backup works. The owner can also press "Back up now".

## 10. Notifications (bell only)

The bell shows:
- items below zero
- low stock
- items expiring soon, and items that have expired
- supplier bills due soon, due today, or overdue
- credit customers who are overdue or over their limit
- a reminder if yesterday was not closed
- a failed backup (e.g. the USB drive is not plugged in)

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
| Normal cutting loss | 10% to start; weigh it for a week, then set the real figure |
| Cutting-loss warning | 3 points above normal warns, 5 points above needs the owner PIN |
| Part cost | Shared by selling price |
| Bill rounding | Nearest rupee |
| Cash difference limit | Reason needed above Rs. 50 |
| Backup | At each day close, to a USB drive, last 30 kept |
| Item cost after a GRN | Last cost, not average |
| Credit limit warning | At 80% of the limit |
| Expiry warning | 7 days before |
| Supplier bill warning | 3 days before the due date |
| Units and wastage reasons | Fixed lists, not editable |
