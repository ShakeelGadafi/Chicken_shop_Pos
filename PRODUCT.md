# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Same as the owner's CrediFlow app, plus three additions the owner asked for:
- Client: React + Vite + Tailwind CSS + **shadcn/ui** (the owner wrote "shadesUI"; read as shadcn/ui).
- Server: Express + Prisma + PostgreSQL.
- **zod** for validation and **winston** for logging.
- Can be hosted online, and must also work offline (owner, 2026-12-24). Offline means running on the shop PC.

## Users

- **Cashiers:** two or three staff. They serve customers at one counter all day, weigh chicken, take cash, card and credit, and do the day-end chicken reconcile.
- **Owner:** one person. Sets prices, master data and user permissions, pays suppliers, closes the day, reads reports, and types the owner PIN to allow actions a cashier is blocked from.

## Product Purpose

A single-machine point of sale for a small chicken shop that also sells groceries. Billing and cashier work on one screen.

It replaces guesswork about chicken stock with a simple day-end reconcile:
- Selling a part takes its weight off the main (skinless) chicken.
- Once a day staff weigh all that is left, and what is missing is saved as wastage.

Success means:
- fast, mistake-free billing at the counter
- credit and supplier money tracked the way CrediFlow does it
- a day close that balances

## Positioning

Built around how a small chicken counter actually works:
- Chicken with skin and skinless are bought by kg. Parts are cut to order from skinless.
- Sales are never blocked by stock.
- Stock is put right once a day by weighing leftovers, not by entering every cut.
- Owner control uses an on-the-spot owner PIN rather than separate logins.

## Operating Context

- **The counter:** one shop computer with a normal monitor, mouse and keyboard. A barcode scanner types into the search box. A receipt printer (80mm) and cash drawer are attached.
- **Usage:** all day, by staff who move between the scale, the counter and customers.
- **Weighing:** the weight is typed in by the cashier; there is no scale cable.
- **Daily rhythm:**
  1. Open the day with opening cash.
  2. Bill all day.
  3. Hold bills when needed.
  4. Reconcile chicken at night.
  5. Count cash.
  6. Close the day.
- **Language and money:** English only on screen. Money in Sri Lankan rupees (Rs.).

## Capabilities and Constraints

Full rules: `docs/business-logic.md`.

**Modules**
- Master data: items, categories, suppliers, credit customers, users, shop settings
- Billing and cashier
- Stock, with expiry batches for groceries
- Purchase orders and GRN
- Supplier bills and payments
- Credit customers
- Day-end reconcile and cash close
- In-app bell notifications
- Reports

**Constraints**
- Keyboard shortcuts matter (F-keys for search, weigh, customer, pay).
- No SMS and no WhatsApp at all.
- One counter, one branch.

## Brand Commitments

None. The shop has no name, logo or colours to honour yet. "Hilltop Chicken & Grocery" in the mockups is a placeholder.

## Evidence on Hand

- Figma mockups: file "CrediFlow — Back Office Redesign", page "Chicken Shop POS".
- Product photos in the mockups are Wikimedia Commons stand-ins.
- All names, prices and figures in the mockups are synthetic. There are no real customers, sales data or testimonials yet.

## Product Principles

1. **Never block a sale.** Let the counter keep moving and put stock right at day end.
2. **One screen, one flow.** Billing and taking money happen together, mostly from the keyboard.
3. **Simple over complete.** Leave out what a small shop won't use (multi-branch, loyalty, scale cables).
4. **The owner stays in control without hovering.** Per-user permissions, the owner PIN for exceptions, and an activity log.
5. **Money must balance.** Every rupee in or out of the drawer shows up at the day close.

## Accessibility & Inclusion

No product-specific requirement established beyond readable figures and clear states for staff working at speed.
