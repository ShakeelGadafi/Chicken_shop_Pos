# Stages 2 and 3: Shop Setup and Billing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** The owner sets up items, prices, customers, suppliers, users and the shop. A cashier can then sell for cash, card or credit, hold bills, reprint and cancel.

**Architecture:** One service and one route file per module in `backend/src`. Money rules are pure functions in `logic/billing.js`. The unpaid bill lives in the browser; the backend works out every price and total again when it is paid.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` sections 6 to 9 and 12 (items 2, 3).

## Decisions made here

- Photos are JPEGs in PostgreSQL (`ItemPhoto`), shrunk in the browser. Replaces `uploads/` and multer. Served without login at `/photos/:id`, because an `<img>` cannot send one.
- `PriceChange` records every selling price, for "yesterday" and the price history.
- `Bill.request_id` is unique, so a retry returns the first bill instead of selling twice.
- Paying, holding and cancelling lock the open day's row first. That keeps bill numbers without gaps, and stops the day closing mid-sale.
- One owner PIN can approve everything one request needs (price, discount and credit limit together). The approval lists each one.
- Only an owner, or the owner's PIN, can create or edit an owner, or give a permission the editor does not have.
- The whole chicken item is chosen in shop settings, which sets its `chicken_role`.
- An item's unit cannot change once it has stock history.
- Left for their own stages: expiry batches (4), customer payments (6), cash in and out (7), backup tab (7).

## Review Focus

- The same sale sent twice, or twice at once: one bill, stock moved once.
- A price changed by the owner while a bill is open: the cashier is told, not silently charged differently.
- Stock below zero: the sale still goes through.
- A bill of half grams or half units (`1.5` eggs): refused with a clear message.
- The last active owner is switched off or made a cashier: refused.

## Tasks

- [x] **1. Backend setup data:** migration; items, photos, prices, categories, customers, suppliers, users, settings. Tests in `backend/test/setup.test.js`
- [x] **2. Backend billing:** `lineTotal`, `billTotals` in `logic/billing.js`; `pay`, `hold`, `discard`, `cancel`, `list`, `get`. Tests in `backend/test/billing.test.js`
- [x] **3. Setup screens:** Items, Daily prices, Categories, Customers, Suppliers, Shop, Users
- [x] **4. Billing screens:** counter, weigh popup, payment popup, held bills, past bills, receipt
- [x] **5. Check in Chrome** against the Figma screens, on the shop PC build
