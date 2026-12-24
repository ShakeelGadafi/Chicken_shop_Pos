# Stage 6: Credit Customers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Customers pay off what they owe, get a receipt and a statement, and money owed from before the POS can be entered.

**Architecture:** `customer-payment.service.js` mirrors `supplier-bill.service.js` and shares `allocate` and `paidStatus`. `opening-balance.service.js` handles both customers and suppliers.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` section 8 (Payments, Opening balances, Cancel a payment). Business logic sections 7, 7a and 8a.

## Decisions made here

- `Bill.owed_from` is now also set on credit sales (the business day), so sales and opening balances share one "oldest first" order.
- `CustomerPayment.request_id` is unique, so a retry never takes a payment twice.
- A payment cannot be more than what is owed. There is no advance payment.
- Deleting an opening balance marks it CANCELLED. A cancelled payment may still point at it.
- The same party, amount and date twice is refused, so a retry cannot double an opening balance.
- Opening balances are only for people who can edit customers and suppliers. Others are refused, not asked for the owner PIN.
- A statement shows what still stands: credit bills, opening balances and payments. Cancelled ones are left out.

## Review Focus

- An older opening balance entered after newer credit bills: it is paid first.
- The same payment sent twice at once: saved once.
- An opening balance lowered below what was paid, or deleted after a payment.
- A sale cancelled after a payment cleared part of it: refused.
- Cancelling a drawer payment from a closed day: today's cash goes out only if the user says so.

## Tasks

- [x] **1. Backend:** migration, payments, cancel, statement, opening balances. Tests in `backend/test/credit.test.js`
- [x] **2. Screens:** Take payment, Payments, statement and receipt printing, Opening balances
- [x] **3. Check in Chrome** on the shop PC build
