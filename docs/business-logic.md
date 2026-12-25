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
| **Items** | Name, photo, product code (required), category, brand, sold by (kg or unit), selling price, cost price (required for chicken from a supplier), price printed on the pack (optional; it may not be sold for more), barcode (optional), low-stock level. Ticks: **Chicken part** (cut from the main chicken), **Track expiry** (groceries) and **Price changes every day** (shows it on the Daily prices page; packets keep their price). A new brand or category can be typed and added right there |
| **Categories** | Chicken, Frozen, Grocery. The owner can add more |
| **Suppliers** | Name, phone, address, credit days (e.g. 30) |
| **Credit customers** | Name, phone, address, credit limit, credit days. A new customer must have a Sri Lankan phone number (mobile or land line) |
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
| | Weigh the chicken | Yes |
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
- weighing the chicken, and weighing it again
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
| Weighing the chicken | Main chicken − (what is missing, saved as wastage) |
| Stock count or adjustment | + or −, with a reason (needs permission) |

- **A sale is never blocked.** Stock can go below zero.
  - It means a mistake, so it shows on the dashboard.
- **Every grocery can have an expiry date and a batch number on each purchase line.** With Track expiry ticked, a purchase cannot be saved without the date. The batch number can always be left empty. Chicken has neither.
  - Each delivery line records how many came in and their expiry date.
  - A sale takes from the stock that expires first, automatically.
  - The bell warns 7 days before something expires, and again once it has expired.

## 4a. Words and pages

The screens use plain words. This document keeps the older names where they are shorter.

| In this document | On the screen |
|---|---|
| GRN, delivery | Purchase |
| GRN number | Pu ID, like Pu 0001 |
| PO | Order |
| Billing | Sell |
| Buying | Buy |
| Day end | Close shop |
| Opening balance | Old debt |

**Staff** (everybody who may not see reports) start on four large buttons: Sell, Buy, Weigh chicken, Close shop. Their other pages are smaller buttons below. They see only what the owner allows.

**The owner's first page** shows sales today, what customers owe, what we owe suppliers, how much of each chicken is left, and the wastage of the last weighing. The cash that should be in the drawer is not shown, because the count at closing is done without knowing it.

## 5. Chicken: buying, selling and weighing

Changed by the owner on 2026-12-25.

**Two chickens.** Chicken with skin and skinless chicken are bought separately, by kg, and each has its own stock. With skin is sold only as a full chicken. All parts are cut from skinless, which is the **main chicken** (chosen in Settings).

**Selling a part** (breast, leg, wings and so on) takes its weight off the main chicken immediately. A part has a selling price, but no stock and no cost of its own. It cannot be delivered, ordered or counted. A part thrown away as wastage also comes off the main chicken. Cancelling a bill puts the weight back.

**One weight a day for each chicken.** Staff put all the main chicken that is left on the scale together: uncut chicken and cut parts, without bones or waste. Chicken with skin is weighed on its own, with its own wastage record. It is found by itself: any item in the main chicken's category that is sold by kg and is not a part. It is asked only while there is some in stock.

```
Wastage   = stock in the system - weight on the scale
Wastage % = wastage / (sold since the last weighing + wastage)
```

**Example.** 100 kg bought at Rs. 920 and 90 kg sold, so the system says 10 kg. The scale says 4 kg. Wastage is 6 kg (6.25% of the 96 kg used), Rs. 5,520. Stock is then 4 kg.

**When.** At day end, or the next morning by ticking "Weigh tomorrow morning" when closing.
- A morning weight is saved for the day before. If chicken was already sold that morning, one weight covers both days.
- Weighing cannot be left two days in a row. The bell reminds in the morning.
- The printed report of the closed day does not change. The wastage shows in Reports.

**Checks before saving**
- More on the scale than in the system: "Did you forget to enter a delivery?" Saving it needs a reason and the owner PIN. No wastage is recorded.
- The shop sets its **normal loss %** (10% to start). At 3 points above normal, show a warning. At 5 points above, saving needs the owner PIN.
- The weighing can be **redone until the day is closed**. The new weight replaces the old one.

**Profit.** A part costs the same per kg as the main chicken. The wastage found by weighing is its own figure and is subtracted from the profit.

## 6. Billing and cashier (one screen)

- Products appear as photo tiles with a search box.
- **Weighing.** The cashier types the weight, or types an amount (e.g. "Rs. 1,000 worth") and the system works out the weight.
- The price comes from the item. Changing it needs permission or the owner PIN.
- **The bill total is rounded to the nearest rupee**, for every payment method. "Rs. 1,000 worth" is then charged as Rs. 1,000.
- **Paying**

| Method | What happens |
|---|---|
| Cash | Money received is entered, the change is shown, the drawer opens |
| Card | Choose Visa, Master, Amex or Other and enter the last 4 numbers. They are kept with the bill and printed. The full card number is never kept. **Bills > Card** finds card bills by type or number and prints the list, to check against the card machine |
| Credit | Pick a customer, or press **New** to add one. Adding needs the permission to edit customers, or the owner PIN, because it sets the credit limit. A **Paid now** box allows part now and the rest on credit (e.g. "Rs. 2,000 now, rest on credit") |

- **Credit limit.** A warning shows at 80% of the customer's credit limit. Going over the limit needs permission or the owner PIN.
- **Hold a bill** to serve another customer, then bring it back. Deleting a held bill needs a reason and goes into the activity log.
- **Cancel a bill.** Allowed the same day only, before the day is closed. Cancelling:
  - puts the stock back
  - refunds cash
  - reduces what a credit customer owes
- A credit bill that already has payments against it cannot be cancelled until those payments are cancelled (section 8a).
- Bill numbers run in order. Receipts print on 80mm paper.
- **Nothing prints by itself.** A receipt, order or day report prints only when somebody presses Print or ticks "Print receipt". The owner can turn on "Print a receipt after every sale" in Shop settings.

## 7. Credit customers (as in CrediFlow)

- Each credit bill has the amount, how much is paid, how much is left, and a due date (bill date + credit days).
- Status is Unpaid, Part paid or Paid.
- When a customer pays, the money **clears the oldest bills first**. A receipt and a statement can be printed.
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

**Purchase order (PO).** A PO is only a plan. It can be printed, and it does not change stock or money. Status goes Draft → Sent → Part received → Received.

**Delivery (GRN).** Fill it from a PO or enter it directly. Each line has the item, quantity, cost, and for groceries the expiry date (required for items that track expiry) and the batch number. Saving a GRN:
1. Adds the stock.
2. Updates the item's cost to this latest cost.
3. Creates a **supplier bill** with a due date (delivery date + credit days). The credit days are the supplier's, and can be changed for one purchase under "Later" on New purchase. The date to pay shows by itself.
4. Shows a warning if anything came short against the PO.

Also on the same page:
- **Photo of the bill.** Two ways: **Upload an image**, or **Scan with a phone**: a QR code opens a small page on the phone, and the photo taken there comes to the computer by itself. The code works for one photo, for 10 minutes, and the phone needs no login and can open nothing else. On the shop PC the phone must be on the same Wi-Fi. The photo is kept with the GRN and opened from it. Only people who may see costs can open it. It can be taken again or deleted, which needs the permission to enter purchases, or the owner PIN. Saving without a photo is allowed, and the list then shows "No bill photo".
- **The AI reads the bill.** When a photo comes in, it fills in the supplier, bill number, date, items, quantities, costs, expiry dates and batch numbers that it can read. What it cannot read stays empty. Nothing is saved until staff check it and press Save. A line it cannot match waits at the top until staff choose the item, add it as a new one, or leave it out. If the lines do not make the total of the bill, the page says so.
- **New supplier** and **new item** can be added without leaving the page.
- **Selling price** can be changed for items other than chicken. This needs the permission to edit items, or the owner PIN. Cancelling the GRN does not change the selling price back.
- **Paid now.** "Cash" comes out of the drawer, "Bank" does not. It pays this delivery in full, not the oldest bill. It needs the permission to pay suppliers, or the owner PIN. "Later" leaves the supplier bill open.

**The list of purchases** has five tabs. It opens on Overdue when something is late, otherwise on Pending.
- **All:** every purchase with its status, newest first. Its total leaves out the cancelled ones.
- **Overdue:** not fully paid, and the due date has passed. **Pending:** not fully paid, but not late. The earliest due date comes first.
- **Completed:** fully paid. **Cancelled.** The latest one comes first.
- **From and To** cut all tabs to purchases of those dates. Empty means all dates, so an old unpaid purchase is never hidden without someone choosing it. Unpaid purchases are always all there; of the paid and cancelled ones the latest 500, and dates find the older ones.
- The search and "No bill photo" work on all tabs too, and the number on each tab counts what matches.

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
- **Enter it again** cancels the delivery and fills in a new one from it: items, costs, expiry dates, batch numbers, order, invoice number and photo. The goods are out of stock until the new one is saved.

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
1. Weigh the chicken, or leave it for the morning (section 5).
2. Check held bills, and anything still below zero.
3. Count the cash by notes and coins. **The expected cash stays hidden until the count is entered.** A recount is allowed, but the first count is kept in the activity log.
4. Record any shortage or extra. Every difference is saved. A reason is required only above the cash difference limit (Rs. 50 to start).
5. Enter how much cash stays in the drawer for tomorrow.
6. **Close the day.** This needs permission or the owner PIN. It locks the day. The day report can then be printed.

Only one day can be open at a time.

**Backup.** Closing the day saves a copy of all data to a USB drive and keeps the last 30 copies. Photos are not in it: they are kept in Cloudflare R2. If the copy fails, the day still closes and the bell warns until a backup works. The owner can also press "Back up now".

## 10. Notifications (bell only)

The bell shows:
- items below zero
- low stock
- items expiring soon, and items that have expired
- supplier bills due soon, due today, or overdue
- credit customers who are overdue or over their limit
- a reminder if yesterday was not closed, or its chicken was not weighed
- a failed backup (e.g. the USB drive is not plugged in)

Each person sees only the notifications for the areas they have permission for.

## 11. Reports

- Daily sales, split by cash, card and credit
- Sales by item and by category
- Profit (owner only)
- Stock and its value
- Chicken sold and lost each day, and all wastage
- What customers owe, and what we owe suppliers
- Day reports: every closed day (the last 60), with its cash short or over. Press a day to see its full report and print it again.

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
| Part cost | Same per kg as the main chicken |
| Bill rounding | Nearest rupee |
| Cash difference limit | Reason needed above Rs. 50 |
| Backup | At each day close, to a USB drive, last 30 kept |
| Item cost after a GRN | Last cost, not average |
| Credit limit warning | At 80% of the limit |
| Expiry warning | 7 days before |
| Supplier bill warning | 3 days before the due date |
| Units and wastage reasons | Fixed lists, not editable |
