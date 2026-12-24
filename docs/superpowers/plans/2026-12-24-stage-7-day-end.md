# Stage 7: Day End Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Weigh the leftover chicken, count the cash without seeing what is expected, close the day, print the day report, and back up the data.

**Architecture:** `logic/reconcile.js` and `logic/cash.js` are pure. `reconcile.service.js` moves stock only through `stock.service.js`. `day-end.service.js` holds cash moves, the count and the close. `backup.service.js` runs `pg_dump`.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` sections 8 (Reconcile, Expected cash, Day close) and 10 (Backup). Business logic sections 5 and 9.

## Decisions made here

- Every chicken item must get a weight. 0 means none left, so a forgotten part is not taken as loss.
- A redo first undoes the old reconcile, then checks the stock the screen showed, all in one transaction.
- When the weights do not add up (negative loss, or more whole chicken than the system has), part costs stay as they are.
- Part costs are shared only between parts that were made that day.
- If cash moves after the count, the day cannot be closed until it is counted again.
- The day report is saved on the day when it closes (`Day.report`), so later changes never alter it.
- A mistake in cash in or out is corrected by entering the opposite. Nothing is deleted.
- Backups run only on the shop PC. A hosted database is backed up by its host.
- `npm run restore` always restores into a new database, never over an existing one. It replaces the `restore.ps1` in the spec.

## Review Focus

- A sale while the chicken is being weighed: that item must be weighed again.
- A redo after more sales, and a redo after the costs were changed.
- Two people closing at once, or a close sent twice: closed once.
- A credit payment, supplier payment or bill cancelled after the count: the count is out of date.
- The USB drive missing or full: the day still closes, and older copies are not deleted.

## Tasks

- [x] **1. Backend:** migration, reconcile and redo, cash moves, count, close, report, backup, restore. Tests in `backend/test/day-end.test.js`
- [x] **2. Screens:** Weigh chicken, Cash in and out, Close the day, Past days, day report printing, Backup settings
- [x] **3. Check in Chrome** on the shop PC build, and restore a backup into a spare database
