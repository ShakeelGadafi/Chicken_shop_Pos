# Stage 9: Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** The reports in business logic section 11, for any range of dates.

**Architecture:** `backend/src/services/report.service.js` answers `GET /reports?from&to` with four lists: sales by day, sales by item, cutting loss by day, wastage. The screen adds up the totals. Stock value and debts are worked out from the lists the app already loads. Day-end history is the Past days page.

**Spec:** business logic sections 5 (profit) and 11; design spec section 8.

## Decisions made here

- A sale belongs to the business date of its day, not to the clock.
- Profit = sales − cost of what was sold − wastage. Cutting loss is shown but not subtracted, because the cost of the parts already carries it.
- Stock count corrections are not in the profit: an opening stock count would look like a gain.
- Cost is rounded for each line, so days, items and totals add up to the same cent.
- Sales by item are before the bill discount. Discount and rounding are one line below, so both reports end at the same total.
- Until the chicken is weighed, parts sold today use their last known cost.
- Reports need `reports.view`. There is no owner PIN popup, because each change of date would ask again.
- Left out: charts, export and printing.

## Tasks

- [x] **1. Backend:** `GET /reports`, tests in `backend/test/reports.test.js`
- [x] **2. Screens:** Sales and profit, Items, Losses, Stock and debts, Day end history
- [x] **3. Check in Chrome**, then run a mini business from an empty shop and check every figure by hand
