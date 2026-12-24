# Stage 8: Home and Bell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** A home page that shows how the day is going and what needs attention, and a bell with the same list on every page.

**Architecture:** `backend/src/services/home.service.js` works out both lists on request from the existing lists (customers, supplier bills, batches). No new table. The bell asks every 5 minutes, and after every save on a stock, buying or credit screen.

**Spec:** business logic section 10; design spec sections 6 (notifications have no table), 7 and 10.

## Decisions made here

- Who sees what: stock notices need any `stock.*` permission; supplier bills need `money.supplier_payment`; customers need `money.customer_payment` or `billing.credit`; backup notices need `money.close_day`; "day not closed" is for everyone.
- Chicken parts below zero are left out. That is normal until the day-end weighing.
- One line per customer and per supplier, not one per bill.
- A notice goes away when its cause does. There is no "mark as read".
- Home never shows expected cash, because the cash count is blind. The split by cash, card and credit needs `reports.view`.
- Added: a notice for the owner when no backup folder is set on the shop PC.
- Profit, best sellers and charts are left to stage 9 (reports).

## Tasks

- [x] **1. Backend:** `GET /home`, `GET /notifications`, tests in `backend/test/home.test.js`
- [x] **2. Screens:** bell in the top bar, home page, links that open the right item, customer or supplier
- [x] **3. Check in Chrome** as owner and cashier
