# Stage 5: Buying Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Order from suppliers, receive goods into stock, see what is owed, and pay suppliers. Mistakes are cancelled, never erased.

**Architecture:** `purchase.service.js` holds orders and deliveries, `supplier-bill.service.js` holds bills and payments. Stock still changes only through `stock.service.js`. Order status and oldest-first allocation are pure functions in `logic/buying.js`.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` sections 6, 8 and 12 (item 5). Business logic sections 8 and 8a.

## Decisions made here

- `Grn.request_id` and `SupplierPayment.request_id` are unique, so a retry never receives or pays twice.
- `PurchaseOrder.expected_date` added, as in Figma.
- "Save and print" marks an order as Sent. An order can be edited or deleted until something is received on it.
- Figma's "Save draft" for a delivery is replaced: the form is kept in the tab until it is saved or cleared.
- Figma's "How is it paid?" on a delivery is replaced by a "Pay supplier" button on the saved delivery. One place takes payments, always oldest bill first.
- An expiry date is required for items that track expiry, and cannot be before the delivery date.
- The same invoice number twice from one supplier is refused while the first delivery stands.
- A payment cannot be more than what is owed. There is no advance payment.
- Orders, deliveries and supplier bills show costs, so they open only for people who receive goods, order, pay suppliers, or see reports.
- Cancelling a delivery takes back its own batch first, then stock without a date, then what expires first.

## Review Focus

- The same delivery or payment sent twice, or twice at once: saved once.
- A delivery into stock that is below zero, and then cancelled: stock and batches still agree.
- Cancelling a delivery that was partly sold, or that has been paid.
- Two deliveries on one order, then the first cancelled: the order's status follows.
- Cancelling a cash payment from a closed day: today's cash moves only if the user says so.

## Tasks

- [x] **1. Backend:** migration, `logic/buying.js`, orders, deliveries, bills, payments, both cancels. Tests in `backend/test/buying.test.js`
- [x] **2. Screens:** Purchase orders, Deliveries, New delivery, Bills to pay, Payments made, order printout
- [x] **3. Check in Chrome** on the shop PC build
