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
| **Items** | Name, photo, category, sold by (kg or unit), selling price, cost price, barcode (optional), low-stock level. Two ticks: **Chicken part** (cut from the main chicken) and **Track expiry** (groceries) |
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
- **Expiry dates are kept only for items with Track expiry ticked.**
  - Each delivery line records how many came in and their expiry date.
  - A sale takes from the stock that expires first, automatically.
  - The bell warns 7 days before something expires, and again once it has expired.

## 4a. Words and pages

The screens use plain words. This document keeps the older names where they are shorter.

| In this document | On the screen |
|---|---|
| GRN, delivery | Purchase |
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
| Cheque | Choose the customer and enter the cheque number, the bank, the date on it, and whose it is: the customer's own cheque or another person's (a party cheque, with the name). The bill counts as paid. A cheque is not cash, so it is not in the drawer count |
| Card | Choose Visa, Master, Amex or Other and enter the last 4 numbers. They are kept with the bill and printed. The full card number is never kept. **Bills > Card** finds card bills by type or number and prints the list, to check against the card machine |
| Credit | Pick a customer, or press **New customer** to add one. Adding needs the permission to edit customers, or the owner PIN, because it sets the credit limit. A **Paid now** box allows part now and the rest on credit (e.g. "Rs. 2,000 now, rest on credit") |
| Split | Type how much is paid by cash, cheque, card and credit. The parts must add up to the total. At most one cheque and one card on a bill. In every report each part counts under its own way, so what was paid now on a credit bill counts as cash |

- **New customer** on the cheque and credit screens opens the full customer form without losing the bill.
- **Credit limit.** A warning shows at 80% of the customer's credit limit. Going over the limit needs permission or the owner PIN.
- **Hold a bill** to serve another customer, then bring it back. Deleting a held bill needs a reason and goes into the activity log.
- **Cancel a bill.** Allowed the same day only, before the day is closed. Cancelling:
  - puts the stock back
  - refunds cash
  - reduces what a credit customer owes
- A credit bill that already has payments against it cannot be cancelled until those payments are cancelled (section 8a).
- **Nothing prints by itself.** A receipt, order or day report prints only when somebody presses Print or ticks "Print receipt". The owner can turn on "Print a receipt after every sale" in Shop settings.
- Bill numbers run in order. Receipts print on 80mm paper. **WhatsApp** and **Copy text** on a finished bill and on the Bills page give the same bill as text. WhatsApp opens for the customer's number with the message ready to send.

## 7. Credit customers (as in CrediFlow)

- Each credit bill has the amount, how much is paid, how much is left, and a due date (bill date + credit days).
- Status is Unpaid, Part paid or Paid.
- When a customer pays, the money **clears the oldest bills first**. A receipt can be printed. A statement can be printed, sent by **WhatsApp**, or copied as text.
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

## 7b. Cheques from customers

Every cheque a customer gives, for a bill or for a payment, is on **Customers > Cheques** until the money is there. Each till has its own list.
- **With us**, then **In the bank**, then **Money received**. A cheque cannot be put in the bank before its date. The bell tells when cheques can be taken to the bank.
- **Returned by the bank** (also possible after the money was received): needs a reason and the permission to cancel payments, or the owner PIN.
  - The customer owes the amount again, plus the bank charge if one is entered. It is a debt of its own, due the same day.
  - The old bill or payment and closed days do not change, and it is not counted as a new sale.
- **Second payment**: cash, card, bank or another cheque, and it can be in parts. It clears this cheque first, not the oldest bill. A new cheque comes on the same list and can be returned too.
- A wrong press can be undone one step, unless the customer has already paid for the returned cheque.
- Cancelling a bill or a payment gives its cheque back to the customer. That works only while the cheque is still with us.
- A bank charge is only what the customer owes. The shop's own bank account is not kept in this system.

## 8. Suppliers and buying

**Purchase order (PO).** A PO is only a plan. It can be printed, and it does not change stock or money. Status goes Draft → Sent → Part received → Received.

**Delivery (GRN).** Fill it from a PO or enter it directly. Each line has the item, quantity, cost, expiry date (for items that track expiry), and for anything but chicken the batch number printed on the pack, which can be left empty. Stock shows the batch numbers next to the expiry dates. Saving a GRN:
1. Adds the stock.
2. Updates the item's cost to this latest cost.
3. Creates a **supplier bill** with a due date (delivery date + credit days). The credit days are the supplier's, and can be changed for one purchase under "Later" on New purchase. The date to pay shows by itself.
4. Shows a warning if anything came short against the PO.

Also on the same page:
- **Photo of the bill.** Uploaded as a picture, or taken with a phone. **Scan QR with a phone** shows a QR code that opens a small page on the phone, and the photo taken there comes to the computer by itself. The code works for one photo, for 10 minutes, and the phone needs no login and can open nothing else. On the shop PC the phone must be on the same Wi-Fi. It is kept with the GRN and opened from it. Only people who may see costs can open it. Saving without a photo is allowed, and the list then shows "No bill photo".
- **New supplier** and **new item** can be added without leaving the page.
- **Selling price** can be changed for items other than chicken. This needs the permission to edit items, or the owner PIN. Cancelling the GRN does not change the selling price back.
- **Paid now.** "Cash" comes out of the drawer, "Bank" and "Cheque" (number, bank, date) do not. "Cheque" is only for other items: a purchase with any chicken in it is paid later, by cash or by bank. It pays this delivery in full, not the oldest bill. It needs the permission to pay suppliers, or the owner PIN. "Later" leaves the supplier bill open.

**Paying a supplier**
- Enter the amount and the method: cash, bank, or cheque (with cheque number, bank and date). One cheque number of one bank can pay only once.
- Payments clear the oldest bills first.
- If the cash is taken **out of the drawer**, it reduces the expected cash at day end.

The bell warns when a supplier bill is due in 3 days, due today, or overdue.

**Calendar (Suppliers > Calendar, as in CrediFlow)**
- Each day shows the supplier bills to pay, our cheques, and the cheques from customers. The owner also sees the wholesale cheques, because both go to the same bank.
- **Chicken is not in it** (owner's rule, 29 Dec 2026). A purchase with any chicken in it is left out of the calendar and of the bank reminder, whoever the supplier is. The bell still tells when its bill is due. One cheque that pays chicken and other bills together is shown in full.
- On top: late to pay, to pay in 7 days, money to **keep in the bank** for our cheques (for each bank), and money coming in.
- The bell says how much to keep in the bank from 3 days before the date of our cheque. After its date, the cheque is marked **Money left the bank**. Until then the bell keeps asking.
- **Party cheque.** In Bills to pay, "Party chq" shows the customers' cheques that are with us. Tick the ones given to the supplier; the amount is their total, and may not be more than is owed. Each cheque is a payment of its own. It needs no money in our bank, so it leaves the calendar. Wholesale cheques are shown to the owner only.
- **Split payment.** One payment to a supplier in parts: cash, bank, our cheque and customers' cheques. All parts are saved together or not at all. Each part is then a payment of its own in Suppliers > Payments, and is cancelled on its own.
- **Receipt.** After a payment to a supplier the receipt opens: print, WhatsApp or copy text. A split payment has one receipt with all its parts. Suppliers > Payments > Receipt opens it again as a copy.
- **A party cheque comes back.** Customers > Cheques > "Bank returned it": the customer owes the amount again (with the bank charge), and the supplier's bill is open again for that cheque. If the supplier only hands the cheque back, cancel the payment in Suppliers > Payments: the cheque is with us again.
- Our cheque that was returned is cancelled in Payments (reason "Cheque bounced"). Its bills are then open again.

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

**The drawer can never go below zero.** Anything that takes cash out (supplier payment, paid-now purchase, cash out, cancelled bill or customer payment) is stopped when the drawer has less than that. The till shows how much is missing and asks for the owner's cash. "Owner put in" saves that cash and the payment together. For staff it needs the owner PIN. Each time this happens it is in the history, because the answer shows what is in the drawer. The owner's cash is on the day report and the monthly report on its own line: it is not a sale. "Owner gave cash" and "Owner took cash" can also be entered in Cash in/out. A day that is already below zero must be put right before it is closed.

**Day end, in order**
1. Weigh the chicken, or leave it for the morning (section 5).
2. Check held bills, and anything still below zero.
3. Count the cash by notes and coins. **The expected cash stays hidden until the count is entered.** A recount is allowed, but the first count is kept in the activity log.
4. Record any shortage or extra. Every difference is saved. A reason is required only above the cash difference limit (Rs. 50 to start).
5. Enter how much cash stays in the drawer for tomorrow.
6. **Close the day.** This needs permission or the owner PIN. It locks the day. The day report can then be printed.

Only one day can be open at a time.

**Backup.** Closing the day saves a copy of all data to a USB drive and keeps the last 30 copies. New photos are not in it: they are kept in Cloudflare R2. If the copy fails, the day still closes and the bell warns until a backup works. The owner can also press "Back up now".

**Daily and monthly report (Reports).** One day beside the day before, or one month beside the month before: sales by payment type, profit, wastage, purchases (chicken and other items apart), payments to suppliers and from customers, returned cheques, cash in and out, cash short or extra, and the items sold most. A month that is not over is compared with the same days of the month before. Rent and wages are not kept in this system, so they are not in the profit.

## 9a. Wholesale (owner only)

The owner has a second till for wholesale, opened with the **Wholesale** button at the top left. It is purple, so it is not mixed up with the shop.

- **Separate:** the day (opened and closed on its own, at any time), the cash drawer, bills (W-1, W-2, the shop has B-1, B-2), held bills, customers with their credit, payments and old debts, cash in/out, day reports and sales reports.
- **Shared:** items, stock, cost prices and suppliers. Both tills take from the same stock, one sale at a time.
- **Price:** each item asks for the quantity and shows the cost price beside the selling price. The selling price starts at the shop's price and can be changed for this bill only. A price below cost shows a warning but is allowed.
- **Weighing** is done once, in the shop. "Sold" counts both tills, so closing wholesale does not ask for a weight. Wastage is only in the shop's reports.
- **Closing** shows all the day's figures at once: cash sale, card, cheque, credit, total sale, and the cash that should be in hand. The owner then types the cash counted as one figure. The shop still counts before seeing the expected cash.
- Staff cannot use it. The server refuses them too, and an owner PIN does not open it.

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
| Part cost | Same per kg as the main chicken |
| Bill rounding | Nearest rupee |
| Cash difference limit | Reason needed above Rs. 50 |
| Backup | At each day close, to a USB drive, last 30 kept |
| Item cost after a GRN | Last cost, not average |
| Credit limit warning | At 80% of the limit |
| Expiry warning | 7 days before |
| Supplier bill warning | 3 days before the due date |
| Units and wastage reasons | Fixed lists, not editable |
