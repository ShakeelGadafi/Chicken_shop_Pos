# Chicken shop software: report and upgrade plan

25 December 2026. **The owner's decision:** build way A only. No percentages, no split of purchases (C), and no day-end button: a part sale reduces the main chicken immediately.

**Done:** database repair, parts reduce the main chicken, one weight a day (or the next morning), wastage record, profit with wastage as its own figure. The rules are in `docs/business-logic.md`, section 5. Text below about percentages, the split and the day-end button is no longer the plan.

**Also done:** purchase screen with bill photo, new supplier, selling price and paid now.

**Also done:** simple screens. One difference from section 6: the owner's first page shows what customers owe, and not the cash in the drawer, so that the cash count stays honest.

**Not started:** shop trial.

## 1. Short answer

The software already has a good base: billing, credit, suppliers, expiry dates, staff PINs, cash count and reports. Four things do not match the shop:

1. It knows one main chicken. The shop has two: **with skin** and **skinless**.
2. Selling a part does not reduce the main chicken until night.
3. Staff must weigh every part at night. The shop wants **one total skinless weight**.
4. The supplier's bill photo cannot be kept with the purchase.

Fix these first, then make the screens simpler.

## 2. How the shop works

| | Bought | Sold | Main stock |
|---|---|---|---|
| Chicken with skin | By kg, at any time | Full chicken only | With skin |
| Chicken skinless | By kg, at any time | Full, or as parts | Skinless |
| Breast, legs, wings and other parts | Not bought, cut in the shop | By kg | **Skinless** |
| Eggs, sausages, grocery | Normal | Normal | Its own stock |

## 3. What other shop software does

| What I found | Ours today | What we should do |
|---|---|---|
| Gofrugal's butcher software compares the raw meat that goes in with what comes out, to show waste and loss [1] | Has this, but for one chicken and with every part weighed | Keep the idea, with one total weight |
| A poultry shop guide says to record opening stock, purchases and sales, count what is left each day, and find the reason for any difference [2] | Has this | Add a clear wastage record |
| The same site measures loss as (bought - sold) / bought, and warns that shops forget the unsold chicken [3] | Counts unsold chicken correctly | Keep our way: it is more exact |
| Odoo takes a product apart into its pieces as a separate job each time [4] | Not needed | Do not copy. It is extra typing for every cut |
| Toast reads a photo of the supplier bill, but a person must check every line before stock changes [5] | No photo at all | Keep the photo first. Automatic reading can come later |
| Sri Lankan sellers advertise bills in English or Sinhala [6] | English only | Your choice, see section 8 |

I found no product page that describes your exact way of working: two main chickens, parts reducing skinless, and one weight a day. These are sellers' own pages, not tests I did.

**Percentages are a guide, not the truth.** One table for a standard broiler gives breast 40%, thigh 32%, drumstick 16% and wing 12% [7]. Your birds and your cutting will differ. So the split shows **about** how much of each part there is, and the daily weight gives the true figure.

## 4. The new way chicken stock works

**First, the split (C).** When skinless chicken is purchased, the software divides it into parts by your percentages. The owner sets them once in Settings, and they must add up to 100, with bones and waste included.

| 100 kg skinless purchased | Example % | About |
|---|---|---|
| Breast | 35 | 35 kg |
| Legs | 40 | 40 kg |
| Wings | 10 | 10 kg |
| Liver, gizzard, neck | 8 | 8 kg |
| Bones and waste | 7 | 7 kg |

These percentages are only an example. To get yours, cut a few birds and weigh each part.

**Then, selling (A).** 1 kg of breast sold takes 1 kg off breast **and** 1 kg off the skinless total: breast 35 to 34, skinless 100 to 99. A full skinless chicken sold takes a little off every part, by the same percentages.

The **skinless total is the real stock**. The part figures are a guide and are shown with the word "about". If a part reaches 0, it can still be sold.

**Both ways, as you asked.** The owner chooses one in Settings:

- **At each sale** (recommended): the part and skinless go down immediately.
- **At day end:** part sales wait in a list. One button, **Reduce skinless now**, takes them all off together.

Both give the same stock at the end. Eggs, sausages and grocery always reduce at the sale.

**Weighing.** Staff type two weights: total with skin, and total skinless. The skinless weight includes uncut chicken and all cut parts left. It does not include bones and waste.

**Example**

| Skinless | kg |
|---|---|
| Bought, at Rs. 920 | 100 |
| Sold, full and parts | 90 |
| Machine says is left | 10 |
| Scale says is left | 4 |
| **Wastage** | **6 kg = Rs. 5,520** |

Wastage is 6 of the 96 kg used, or 6.25%.

After weighing, the 4 kg left is divided into parts again by the same percentages.

**Rules**

- Weigh at night, or press **Weigh tomorrow morning** when closing. The morning weight is saved against the day before. It cannot be put off twice.
- Sales are never blocked while waiting for a weight.
- If the scale shows **more** than the machine, the screen asks: "Did you forget to enter a purchase?" Saving it anyway needs the owner PIN and a reason.
- If wastage is much higher than normal, the owner PIN is needed. Record two weeks first, then set your own normal figure.
- Bad chicken thrown away in the day is entered under Wastage, so it is not mixed with cutting loss.
- If you sell bones, necks or skin, add them as parts. Their weight then counts as sold.

**Wastage record.** One line a day, never deleted: date, chicken, machine kg, scale kg, wastage kg, %, rupees, and who weighed.

**Profit changes.** Today cutting loss is hidden inside each part's cost. In the new way, a part costs the same per kg as skinless, and wastage is its own line, subtracted from profit. This is easier to understand, but one part's profit will look higher than before.

## 5. The new purchase screen

One page, from top to bottom:

```
 [ Supplier  v ] [ + New supplier ]        [ TAKE PHOTO OF BILL ]

 [ picture: WITH SKIN ]  [ picture: SKINLESS ]  [ OTHER ITEM ]

  Skinless     Weight [ 50.0 ] kg   Cost [ 920 ]          46,000
  Sausages     How many [ 24 ]      Cost [ 720 ]          17,280
               Sell at [ 890 ]      Expiry [ 30-03-2027 ]

  TOTAL  Rs. 63,280
  [ PAID NOW: CASH ]   [ PAID NOW: BANK ]   [ PAY LATER ]
```

- Chicken asks for weight and cost only. Other items also ask for selling price and expiry.
- The bill photo stays with the purchase and opens from it at any time.
- If there is no photo, saving still works. The purchase shows "No bill photo", so the owner can follow up.
- Changing a selling price here needs the owner PIN, the same as on the Items page.
- "Paid now: cash" comes out of the drawer, so the night cash count still matches.

**The photo needs a camera.** The cheapest way is a USB webcam on a small stand by the computer. Choosing a file from a scanner or phone also works.

**Automatic reading of the bill** is possible later. It needs internet and a paid service, handwriting can be read wrongly, and staff must check every line. Expiry dates and selling prices are often not on the supplier's bill, so those will still be typed.

## 6. Making it easy for everyone

Rules for every screen and every message:

1. A picture with one or two plain words on each main button.
2. One job on one screen, with one big button to finish it.
3. Numbers are typed on large number keys.
4. Colour always comes with a word or picture, never alone.
5. A mistake message says what to do next: "Type the weight", not "Invalid quantity".
6. Before saving, show the result in large figures: "Wastage 6 kg. Rs. 5,520. Correct?"
7. Nothing important can be lost by one wrong press.

A review of studies on people who cannot read reports that simple drawings were understood better than abstract icons [8]. I could see only its summary. The app already uses drawings of chicken, so we build on that and **test with your own staff**.

| Word now | New word |
|---|---|
| GRN / Delivery | Purchase |
| Buying | Buy |
| Billing | Sell |
| Reconcile | Weigh chicken |
| Cutting loss | Wastage |
| Opening balance | Old debt |
| Day end | Close shop |

Cashiers see four large choices: **Sell, Buy, Weigh chicken, Close shop**. The owner sees everything.

The owner's first page shows six figures: sales today, cash in drawer, skinless left, with skin left, wastage yesterday, and money owed to suppliers.

## 7. Step-by-step plan

Each step is finished and tested before the next one starts.

| Step | Work | Finished when |
|---|---|---|
| **1. Repair the database** | Add the four missing safety rules, including "only one day open". **Nothing is erased.** The tables and present data were checked and already fit | All safety rules are there |
| **2a. Two chickens and the split (C)** | With skin and skinless. Percentages in Settings. Each skinless purchase is divided into parts | 100 kg purchased shows the table in section 4 |
| **2b. Parts reduce skinless (A)** | A sale lowers the part and the skinless total, with both ways in Settings. Cancelling a bill puts the weight back | Selling 1 kg breast lowers breast and skinless by 1 kg, both ways |
| **3. Weigh and wastage** | Two weights, night or morning, the wastage record, the new profit line | The example in section 4 gives 6 kg and Rs. 5,520 |
| **4. Purchase screen** | New supplier button, bill photo, selling price, expiry, paid now | One purchase with a photo is entered without leaving the page |
| **5. Simple screens** | Four choices for cashiers, new words, larger buttons, clearer messages, owner's first page | A staff member sells, buys and weighs without help |
| **6. Shop trial** | Use it beside your present method for two weeks. Set the normal wastage. Change all demo PINs | Stock and cash match your own book |
| **7. Later, if wanted** | Automatic bill reading, Sinhala or Tamil, a scale connected by cable | Decided after the trial |

## 8. Choices I made for you

Tell me if any is wrong.

| Question | My choice |
|---|---|
| Which way is on at the start | Reduce at each sale |
| Do you buy cut parts from a supplier? | No. If you do, that part is set up as a normal item with its own stock |
| Bill photo | Wanted, but does not block saving |
| Camera | USB webcam |
| Split percentages | Example figures until you give yours |
| Language | English in simple words. Sinhala or Tamil later |

## 9. Ways I considered

| Way | Good | Bad |
|---|---|---|
| **A. Parts reduce skinless, one weight a day (chosen, second)** | Nothing extra to type. Matches the shop | Bones show as wastage only after weighing |
| B. Enter every cut into parts | Shows stock of each part | Typing for every cut. Staff will skip it |
| **C. Split each purchase by fixed percentages (chosen, first)** | Automatic. Shows about how much of each part there is | Alone, stock is wrong whenever the cutting differs. A and the daily weight correct it |

The owner chose C first, then A on top of it (25 December 2026).

## 10. Notes for the builder

- **Database repair.** Run only the three partial unique indexes and the `Settings_single_row` check from the first migration, then mark all nine migrations as applied. Back up first.
- **Roles.** Skinless takes the existing `WHOLE` role and stays the only one. With skin is a normal KG item that is also weighed. The one-whole index stays.
- **Split.** Keep the percentage on each part item; bones and waste is the rest up to 100. A part's figure is a guide, kept apart from the stock ledger so that stock value and totals never count the same chicken twice. It is raised by a purchase, lowered by a sale, and set again from the scale weight after weighing. Cancelling a purchase or bill reverses it.
- **At each sale.** The stock movement is written on skinless, with the part named in its note. The bill line stays on the part, so sales by part still work.
- **At day end.** The part's own ledger goes below zero as it does today. The button moves each part's negative stock to skinless. The setting can change only when all parts are at zero.
- **Cancelling a bill** must reverse the movements it really made, not the bill line's item. If the button already ran, the weight goes back to skinless.
- **Cost.** `cost_at_sale` of a part is the skinless cost. Profit reports subtract the value of the wastage. Days already closed keep their old report.
- **Weighing.** `reconcile.js` and `reconcile.service.js` become simpler: no parts made, no shared cost. A morning weight belongs to the last closed day without changing its saved report. If chicken moved today before weighing, the record says so.
- **Purchases.** The server must refuse a purchase line for an item with the `PART` role.
- **Bill photos.** Follow the `ItemPhoto` pattern, but only logged-in users may open them. Item photos are public; supplier bills must not be. Shrink to about 200 KB. Five a day is about 365 MB a year inside every backup, and 30 backups are kept, so review the storage after the trial.
- **Selling price on a purchase** also writes a `PriceChange`, as the Items page does.
- **Paid now** saves the purchase and the payment in one transaction.
- Update `docs/business-logic.md`, `PRODUCT.md`, the seed data and the tests with each step.

## Sources

1. [Gofrugal butcher POS](https://www.gofrugal.com/retail/butcher-pos-system/)
2. [Poultry.care: shrinkage control for poultry retailers](https://www.poultry.care/blog/practical-shrinkage-control-sop-for-poultry-retailers-to-reduce-loss-and-increase-daily-profit)
3. [Poultry.care: how to calculate shrinkage](https://www.poultry.care/blog/how-to-calculate-poultry-shrinkage-percentage-a-simple-step-by-step-method-every-retail-shop-owner-should-know)
4. [Odoo: unbuild orders](https://www.odoo.com/documentation/master/applications/inventory_and_mrp/manufacturing/workflows/unbuild_orders.html) (search summary only)
5. [Toast: AI invoice scanning](https://support.toasttab.com/en/article/Get-Started-With-AI-Invoice-Scanning?lang=en_US)
6. [ikman.lk: POS cashier billing system, Colombo](https://ikman.lk/en/ad/pos-cashier-billing-system-software-with-package-for-sale-colombo) (one of several listings, search summary only)
7. [University of Wisconsin Extension: poultry yields and cuts](https://livestock.extension.wisc.edu/articles/bird-breakdown-exploring-yields-and-cuts-of-poultry)
8. [PeerJ: technology for non-literate vegetable market users](https://peerj.com/articles/cs-3150) (the page could not be opened, search summary only)
