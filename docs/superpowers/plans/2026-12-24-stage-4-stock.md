# Stage 4: Stock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Staff see what is in stock and when it expires, record wastage, and correct stock with a count.

**Architecture:** All stock changes go through `backend/src/services/stock.service.js`, which writes the ledger, the expiry batches and the cached balance together. Which batch to take from is a pure function in `logic/stock.js`.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` sections 6, 8 and 12 (item 4).

## Decisions made here

- `StockMovement.batch_id` says which expiry batch a movement touched. A sale over two batches makes two rows, so cancelling the bill puts each part back where it came from.
- Always true: an item's batches never add up to more than its stock. Stock without a batch is "No date".
- Stock sold before its batch was entered: what comes in covers the shortfall first, and only the rest gets a date.
- Wastage and counts send the stock figure the screen showed. If it changed since, the backend refuses. This also stops one entry being saved twice.
- A count lists only the items that were counted. Items with expiry dates can be counted per date.
- Cutting loss cannot be entered by hand. It comes from the day-end reconcile (stage 7).
- A mistake in wastage is corrected with a stock count. There is no "cancel wastage".

## Review Focus

- A sale during a count: that item is refused with a clear message, not overwritten.
- A bill sold from two batches and then cancelled: each batch gets back its own quantity.
- A sale below zero followed by a cancel: batches never exceed the stock.
- Writing off one batch leaves the batches that expire earlier alone.
- Half an egg, a repeated date, or dates that add up to more than the count: refused.

## Tasks

- [x] **1. Backend:** migration, `fefo`, `stock.service.js`, sales and cancels through it, routes. Tests in `backend/test/stock.test.js`
- [x] **2. Screens:** Stock on hand, Wastage, Stock count, Movements
- [x] **3. Check in Chrome** on the shop PC build
