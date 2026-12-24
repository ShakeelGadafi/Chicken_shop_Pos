// Runs a small shop for five days through the same requests as the screens, and keeps its own books next to it:
// a real chicken on a scale, the shelf, the drawer, and who owes what. The app must agree with them every evening.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, checkStock, login, reset, start, stop, withOwnerPin } from './helpers.js';

const DAYS = 5;
const BILLS_A_DAY = 25;
before(start);
after(stop);

// Money in cents and quantities in thousandths, always whole numbers.
const rs = (n) => (n / 100).toFixed(2);
const kg = (n) => (n / 1000).toFixed(3);
const c = (text) => Math.round(Number(text) * 100);
const g = (text) => Math.round(Number(text) * 1000);
const times = (qty, price) => Math.round((qty * price) / 1000);
const sum = (list, f = (x) => x) => list.reduce((n, x) => n + f(x), 0);
/** The same "random" shop on every run */
let seed = 20261224;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const between = (a, b) => a + Math.floor(random() * (b - a + 1));
const pick = (list) => list[between(0, list.length - 1)];
const date = (n) => new Date(new Date(businessDate()).getTime() + n * 86_400_000).toISOString().slice(0, 10);

let cashier, owner;
const ok = (res) => {
  assert.ok(res.status < 300, JSON.stringify(res.body));
  return res.body;
};
const get = async (path, token = owner) => ok(await call('GET', path, { token }));
const post = async (path, body, token = cashier) => ok(await call('POST', path, { token, body }));
const postWithPin = async (path, body) => {
  const res = await withOwnerPin('POST', path, { token: cashier, body });
  assert.ok(res.blocked, `${path} should ask for the owner PIN: ${JSON.stringify(res.body)}`);
  return ok(res);
};

/** A night passes: everything that was written gets one day older. */
const nextMorning = async () => {
  for (const [table, columns] of Object.entries({
    Day: ['business_date'], Bill: ['owed_from', 'due_date'], SupplierBill: ['owed_from', 'due_date'],
    Grn: ['received_date'], GrnLine: ['expiry_date'], Batch: ['expiry_date'],
  })) {
    await prisma.$executeRawUnsafe(`UPDATE "${table}" SET ${columns.map((x) => `${x} = ${x} - 1`).join(', ')}`);
  }
  await prisma.$executeRaw`UPDATE "Day" SET report = jsonb_set(report, '{businessDate}', to_jsonb(business_date::text)) WHERE report IS NOT NULL`;
};

test('a mini business: five days, every figure checked against separate books', async () => {
  const users = await reset();
  cashier = (await login(users.cashier, '1111')).body.token;
  owner = (await login(users.owner, '9876')).body.token;

  await prisma.settings.create({ data: { shop_name: 'New shop' } }); // the seed makes this row

  // ---- Setting up the shop, as the owner does on the Items, Suppliers, Customers and Settings pages
  const chicken = await post('/categories', { name: 'Chicken' }, owner);
  const grocery = await post('/categories', { name: 'Grocery' }, owner);
  const addItem = async (name, price, over = {}) => {
    const { category = grocery, ...rest } = over;
    const body = {
      name, categoryId: category.id, unit: 'EACH', sellPrice: rs(price), costPrice: '0', barcode: '', lowStockLevel: '0',
      chickenPart: false, trackExpiry: false, isActive: true, ...rest,
    };
    return { id: (await post('/items', body, owner)).id, name, price, unit: body.unit };
  };
  const whole = await addItem('Whole chicken', 118000, { category: chicken, unit: 'KG' });
  const breast = await addItem('Breast', 165000, { category: chicken, unit: 'KG', chickenPart: true });
  const leg = await addItem('Leg', 140000, { category: chicken, unit: 'KG', chickenPart: true });
  const wings = await addItem('Wings', 125000, { category: chicken, unit: 'KG', chickenPart: true });
  const eggs = await addItem('Eggs', 5500, { lowStockLevel: '30' });
  const rice = await addItem('Rice', 24550, { unit: 'KG' });
  const milk = await addItem('Milk', 48000, { unit: 'PACK', trackExpiry: true });
  const soap = await addItem('Soap', 13550);
  const parts = [breast, leg, wings];
  const items = [whole, ...parts, eggs, rice, milk, soap];
  const settings = {
    shopName: 'Mini Shop', address: '', phone: '', receiptFooter: '', printAfterSale: false, wholeChickenItemId: whole.id,
    normalLossPct: '10', lossWarnPoints: '3', lossPinPoints: '5', cashDiffLimit: '50',
  };
  ok(await call('PUT', '/settings', { token: owner, body: settings }));
  const person = { phone: '', address: '', isActive: true };
  const farm = { ...(await post('/suppliers', { ...person, name: 'Farm', creditDays: 2, supplies: 'Chicken' }, owner)), bills: [] };
  const store = { ...(await post('/suppliers', { ...person, name: 'Wholesale', creditDays: 14, supplies: '' }, owner)), bills: [] };
  const customer = (name, creditLimit, creditDays) => post('/customers', { ...person, name, creditLimit, creditDays, canBuyOnCredit: true }, owner);
  const hotel = { ...(await customer('Hotel', '60000', 1)), limit: 6000000, bills: [] };
  const cafe = { ...(await customer('Cafe', '8000', 30)), limit: 800000, bills: [] };
  const credits = [hotel, cafe];

  // ---- The books
  const stock = Object.fromEntries(items.map((i) => [i.id, 0])); // what is really there
  const cost = Object.fromEntries(items.map((i) => [i.id, 0]));
  let milkDates = []; // [{ date, qty }], soonest first
  let drawerLeft = null;
  const history = [];
  const owes = (p) => sum(p.bills, (b) => b.left);
  const clearOldest = (p, amount) => {
    const undo = [];
    for (const b of [...p.bills].sort((a, x) => a.day - x.day || a.no - x.no)) {
      const part = Math.min(amount, b.left);
      b.left -= part;
      amount -= part;
      undo.push([b, part]);
    }
    return undo;
  };
  const seen = async (item) => (await get('/items')).find((i) => i.id === item.id).stockQty;

  // Money owed from before the shop started using the app
  await post('/opening-balances', { type: 'customer', partyId: hotel.id, amount: '2500', owedFrom: date(-20), note: '' }, owner);
  hotel.bills.push({ day: -20, no: 0, left: 250000, due: -19 });
  await post('/opening-balances', { type: 'supplier', partyId: store.id, amount: '4000', owedFrom: date(-15), note: '' }, owner);
  store.bills.push({ day: -15, no: 0, left: 400000, due: -1 });

  for (let n = 0; n < DAYS; n++) {
    if (n) await nextMorning();
    const d = { n, bills: 0, cash: 0, card: 0, credit: 0, discount: 0, rounding: 0, paidNow: 0, newCredit: 0, intoDrawer: 0, received: 0, in: 0, out: 0, suppliers: 0, cancelled: 0, cancelledTotal: 0, lines: [], waste: 0, used: 0, made: 0 };
    history.push(d);

    // ---- Opening
    const current = await get('/day/current', cashier);
    assert.equal(current.day, null);
    assert.equal(current.suggestedOpeningCash === null ? null : c(current.suggestedOpeningCash), drawerLeft);
    d.opening = drawerLeft ?? 500000;
    const day = await post('/day/open', { openingCash: rs(d.opening) });

    // ---- Deliveries
    const receive = async (supplier, lines, over = {}) => {
      const body = { requestId: randomUUID(), supplierId: supplier.id, poId: null, invoiceNo: '', receivedDate: date(0), lines: lines.map(([i, qty, price, expiry]) => ({ itemId: i.id, qty: kg(qty), cost: rs(price), expiryDate: expiry === undefined ? null : date(expiry) })), ...over };
      const saved = await post('/deliveries', body);
      const total = sum(lines, ([, qty, price]) => times(qty, price));
      assert.equal(c(saved.total), total);
      return { ...saved, cents: total };
    };
    const accept = (supplier, delivery, lines) => {
      supplier.bills.push({ day: n, no: delivery.grnNo, left: delivery.cents, due: n + supplier.creditDays });
      for (const [i, qty, price, expiry] of lines) {
        stock[i.id] += qty;
        cost[i.id] = price;
        if (expiry !== undefined) milkDates.push({ date: n + expiry, qty });
      }
      milkDates.sort((a, b) => a.date - b.date);
    };
    const birds = [[whole, Math.max(between(60, 80) * 1000, 120000 - stock[whole.id]), between(88, 96) * 1000]];
    if (n === 0) {
      // Ordered first, and it comes in two parts
      const order = await post('/purchase-orders', { supplierId: farm.id, expectedDate: null, send: true, lines: [{ itemId: whole.id, qty: kg(birds[0][1] + 5000), cost: rs(birds[0][2]) }] }, owner);
      accept(farm, await receive(farm, birds, { poId: order.id }), birds);
      const status = async () => (await get('/purchase-orders'))[0].status;
      assert.equal(await status(), 'PART_RECEIVED');
      const rest = [[whole, 5000, birds[0][2]]];
      accept(farm, await receive(farm, rest, { poId: order.id }), rest);
      assert.equal(await status(), 'RECEIVED');
    } else accept(farm, await receive(farm, birds), birds);
    if (n % 2 === 0) {
      const goods = [[eggs, 180000, 4100 + n * 50], [rice, 50500, 19875], [milk, 8000, 41000, 1], [milk, 12000, 41000, 9], [soap, 40000, 9999]];
      accept(store, await receive(store, goods), goods);
    }
    if (n === 1) {
      // Typed with a wrong cost, so cancelled. The old cost comes back.
      const wrong = await receive(store, [[rice, 10000, 99999]]);
      await postWithPin(`/deliveries/${wrong.id}/cancel`, { reason: 'Wrong cost' });
      ok(await call('PUT', '/items/prices', { token: owner, body: { prices: [{ id: leg.id, price: '1450' }] } }));
      leg.price = 145000;
    }

    // ---- The shelf
    const takeMilk = (qty) => {
      const taken = [];
      for (const b of milkDates) {
        const part = Math.min(qty, b.qty);
        b.qty -= part;
        qty -= part;
        taken.push([b, part]);
      }
      return taken;
    };
    const waste = async (item, qty, reason, over) => {
      await post('/stock/wastage', { itemId: item.id, qty: kg(qty), stockQty: await seen(item), reason, note: '', ...over });
      stock[item.id] -= qty;
      d.waste += times(qty, cost[item.id]);
    };
    for (const old of milkDates.filter((b) => b.date < n && b.qty)) {
      assert.ok((await get('/notifications')).some((x) => x.title === 'Milk has expired'));
      await waste(milk, old.qty, 'Expired', { expiryDate: date(old.date - n) });
      old.qty = 0;
    }

    /** Cuts whole chicken. Some of it is lost, and nobody tells the app. */
    const lossRate = n === 2 ? 0.2 : 0.1;
    const cut = (need) => {
      const bird = Math.max(between(4, 7) * 1000, need * 7);
      assert.ok(stock[whole.id] >= bird, 'the example ran out of chicken');
      const meat = Math.round(bird * (1 - lossRate));
      const share = [Math.round(meat * 0.4), Math.round(meat * 0.38)];
      share.push(meat - share[0] - share[1]);
      parts.forEach((p, i) => (stock[p.id] += share[i]));
      stock[whole.id] -= bird;
      d.used += bird;
      d.made += meat;
    };

    // ---- Selling
    const sell = async (lines, method, { discount = 0, who, paidNow = 0, heldId } = {}) => {
      for (const [i, qty] of lines) if (parts.includes(i) && stock[i.id] < qty) cut(qty);
      const subtotal = sum(lines, ([i, qty]) => times(qty, i.price));
      const total = Math.round((subtotal - discount) / 100) * 100;
      const payment = { CASH: { method, cashReceived: rs(total + pick([0, 5000, 100000])) }, CARD: { method }, CREDIT: { method, paidNow: rs(paidNow) } }[method];
      const body = { requestId: randomUUID(), heldId, customerId: who?.id, discount: rs(discount), lines: lines.map(([i, qty]) => ({ itemId: i.id, qty: kg(qty) })), expectedTotal: rs(total), payment };
      const overLimit = who && owes(who) + total - paidNow > who.limit;
      const bill = overLimit ? await postWithPin('/bills/pay', body) : await post('/bills/pay', body);
      if (random() < 0.2) assert.equal((await post('/bills/pay', body)).id, bill.id); // the network dropped, so it was sent again
      assert.equal(c(bill.total), total);
      if (method === 'CASH') assert.equal(c(bill.changeGiven), c(payment.cashReceived) - total);
      const milkTaken = [];
      for (const [i, qty] of lines) {
        stock[i.id] -= qty;
        if (i === milk) milkTaken.push(...takeMilk(qty));
      }
      return { bill, lines, total, subtotal, discount, method, paidNow, who, milkTaken };
    };
    const book = (s) => {
      d.bills += 1;
      d[s.method.toLowerCase()] += s.total;
      d.discount += s.discount;
      d.rounding += s.total - (s.subtotal - s.discount);
      for (const [i, qty] of s.lines) d.lines.push({ i, qty, total: times(qty, i.price), unitCost: cost[i.id] });
      if (s.method === 'CREDIT') {
        d.paidNow += s.paidNow;
        d.newCredit += s.total - s.paidNow;
        s.who.bills.push({ day: n, no: s.bill.billNo, left: s.total - s.paidNow, due: n + s.who.creditDays });
      }
    };
    const basket = () => {
      const lines = [];
      for (const i of new Set(Array.from({ length: between(1, 4) }, () => pick(items)))) {
        const qty = { [whole.id]: between(9, 16) * 100, [rice.id]: between(1, 6) * 500, [eggs.id]: between(1, 10) * 1000 }[i.id] ?? (parts.includes(i) ? between(5, 32) * 50 + 5 : between(1, 2) * 1000);
        if (!parts.includes(i) && stock[i.id] < qty) continue;
        lines.push([i, qty]);
      }
      return lines.length ? lines : [[breast, 500]];
    };
    const sellSome = async (count) => {
      for (let k = 0; k < count; k++) {
        const lines = basket();
        const roll = random();
        if (roll < 0.55) {
          const subtotal = sum(lines, ([i, qty]) => times(qty, i.price));
          book(await sell(lines, 'CASH', { discount: roll < 0.1 ? Math.floor(subtotal * 0.019) : 0 }));
        } else if (roll < 0.75) book(await sell(lines, 'CARD'));
        else book(await sell(lines, 'CREDIT', { who: pick(credits), paidNow: roll > 0.92 ? 5000 : 0 }));
      }
    };
    await sellSome(BILLS_A_DAY);

    // A bill put on hold and paid later, and one that nobody came back for
    const later = [[breast, 755], [soap, 1000]];
    const onHold = (lines) => post('/bills/hold', { discount: '0', lines: lines.map(([i, qty]) => ({ itemId: i.id, qty: kg(qty) })) });
    const held = await onHold(later);
    const gone = await onHold([[eggs, 5000]]);
    book(await sell(later, 'CASH', { heldId: held.id }));

    // A bill that was a mistake
    const mistake = await sell([[eggs, 3000], [milk, 1000], [leg, 505]], 'CASH');
    await postWithPin(`/bills/${mistake.bill.id}/cancel`, { reason: 'Wrong items' });
    for (const [i, qty] of mistake.lines) stock[i.id] += qty;
    for (const [b, qty] of mistake.milkTaken) b.qty += qty;
    d.cancelled += 1;
    d.cancelledTotal += mistake.total;

    // ---- Money in and out
    const takePayment = async (who, amount, method, intoDrawer) => {
      const paid = await post('/customer-payments', { requestId: randomUUID(), customerId: who.id, amount: rs(amount), method, intoDrawer });
      const parts2 = clearOldest(who, amount);
      assert.equal(c(paid.owesNow), owes(who));
      d.received += amount;
      if (intoDrawer) d.intoDrawer += amount;
      return { ...paid, undo: parts2, cents: amount };
    };
    let toUndo;
    for (const who of credits) if (owes(who) > 100000) toUndo = await takePayment(who, Math.floor(owes(who) * 0.6), who === hotel ? 'CASH' : 'BANK', who === hotel);
    if (toUndo) d.payment = toUndo;
    if (n === 3) {
      // Yesterday's payment was a mistake, and the money is given back from the drawer today
      const old = history[2].payment;
      await postWithPin(`/customer-payments/${old.id}/cancel`, { reason: 'Wrong customer', ...(old.intoDrawer && { cashMoved: true }) });
      for (const [b, part] of old.undo) b.left += part;
      if (old.intoDrawer) d.out += old.cents;
    }
    const paySupplier = async (supplier, amount, method, fromDrawer) => {
      const body = { requestId: randomUUID(), supplierId: supplier.id, amount: rs(amount), method, fromDrawer, chequeNo: method === 'CHEQUE' ? `10${n}` : '', chequeDate: method === 'CHEQUE' ? date(7) : null };
      await post('/supplier-payments', body, owner);
      clearOldest(supplier, amount);
      if (fromDrawer) d.suppliers += amount;
    };
    await paySupplier(farm, 300000, 'CASH', true);
    if (n > 1) await paySupplier(farm, Math.floor(owes(farm) / 2), 'BANK', false);
    if (n === 3) await paySupplier(store, 400000 + 1, 'CHEQUE', false);
    const moveCash = (direction, reason, amount, note = '') => post('/cash-moves', { requestId: randomUUID(), direction, reason, amount: rs(amount), note });
    await moveCash('OUT', 'ICE', 35050);
    d.out += 35050;
    if (n === 1) {
      await moveCash('IN', 'CHANGE', 200000);
      d.in += 200000;
    }

    // ---- Things that break or go missing
    await waste(soap, 1000, 'Damaged');
    if (n === 2) {
      stock[rice.id] -= 750; // weighed short on the shelf
      await post('/stock/count', { reason: 'Stock count', items: [{ itemId: rice.id, stockQty: await seen(rice), counted: kg(stock[rice.id]) }] }, owner);
    }

    // ---- Weighing the chicken
    const weigh = async () => {
      const sheet = await get('/reconcile', cashier);
      const body = { reason: '', items: sheet.items.map((i) => ({ itemId: i.id, stockQty: i.stockQty, weighed: kg(stock[i.id]) })) };
      const loss = d.used - d.made;
      const pct = (loss / d.used) * 100;
      const done = Math.round(pct * 100) / 100 >= 15 ? await postWithPin('/reconcile', body) : await post('/reconcile', body);
      assert.deepEqual([g(done.used), g(done.made), g(done.loss)], [d.used, d.made, loss], 'chicken used, made and lost');
    };
    await weigh();
    if (n === 1) {
      await sellSome(4); // customers came after the weighing, so it is weighed again
      await weigh();
    }
    // Share the cost of the chicken used by selling price, over what was cut today
    const cutToday = parts.map((p) => ({ p, made: stock[p.id] - (history[n - 1]?.partsLeft[p.id] ?? 0) + sum(d.lines.filter((l) => l.i === p), (l) => l.qty) }));
    assert.equal(sum(cutToday, (x) => x.made), d.made);
    const worth = sum(cutToday, (x) => x.made * x.p.price);
    for (const { p } of cutToday) {
      cost[p.id] = Math.round((d.used * cost[whole.id] * p.price) / worth);
      for (const l of d.lines) if (l.i === p) l.unitCost = cost[p.id];
    }
    assert.ok(Math.abs(sum(cutToday, (x) => (x.made * cost[x.p.id]) / 1000) - (d.used * cost[whole.id]) / 1000) < 100, 'part costs add up to the chicken');
    d.partsLeft = Object.fromEntries(parts.map((p) => [p.id, stock[p.id]]));

    // ---- Closing
    const expected = d.opening + d.cash + d.paidNow + d.intoDrawer + d.in - d.out - d.suppliers;
    const difference = { 1: -3000, 3: -12000 }[n] ?? 0;
    const off = expected % 100; // coins below one rupee are not counted
    const rupees = (expected - off) / 100 + difference / 100;
    const closing = { dayId: day.id, cashLeft: '3000', reason: '' };
    assert.equal((await call('POST', '/day/close', { token: owner, body: closing })).body.code, 'HELD_BILLS');
    await post(`/bills/${gone.id}/discard`, { reason: 'Did not come back' });
    const state = await post('/day/count', { denominations: { 5000: Math.floor(rupees / 5000), 100: Math.floor((rupees % 5000) / 100), 1: rupees % 100 } });
    assert.equal(c(state.count.expected), expected, 'expected cash');
    if (n === 3) {
      assert.equal((await call('POST', '/day/close', { token: owner, body: closing })).body.code, 'REASON');
      closing.reason = 'Gave wrong change';
    }
    const report = await postWithPin('/day/close', closing);
    drawerLeft = 300000;
    const sales = d.cash + d.card + d.credit;
    assert.deepEqual(
      {
        bills: report.bills, cash: c(report.sales.cash), card: c(report.sales.card), credit: c(report.sales.credit), total: c(report.sales.total),
        discount: c(report.discount), newCredit: c(report.creditGiven), cancelled: report.cancelledBills, cancelledTotal: c(report.cancelledTotal),
        received: c(report.customerPayments), difference: c(report.difference), taken: c(report.taken),
      },
      {
        bills: d.bills, cash: d.cash, card: d.card, credit: d.credit, total: sales,
        discount: d.discount, newCredit: d.newCredit, cancelled: d.cancelled, cancelledTotal: d.cancelledTotal,
        received: d.received, difference: difference - off, taken: expected - off + difference - 300000,
      },
      `day report ${n + 1}`,
    );

    // ---- Every evening: shelf, dates, costs and debts
    for (const i of await get('/items')) {
      assert.equal(g(i.stockQty), stock[i.id], `day ${n + 1}: stock of ${i.name}`);
      assert.equal(c(i.costPrice), cost[i.id], `day ${n + 1}: cost of ${i.name}`);
    }
    milkDates = milkDates.filter((b) => b.qty);
    const batches = Object.entries(Object.groupBy(milkDates, (b) => b.date)).map(([on, list]) => [date(on - n), sum(list, (b) => b.qty)]);
    assert.deepEqual((await get('/stock/batches')).map((b) => [b.expiryDate, g(b.qty)]), batches, 'expiry dates');
    for (const who of await get('/customers')) {
      const mine = credits.find((x) => x.id === who.id);
      assert.deepEqual(who.openBills.map((b) => c(b.left)), mine.bills.filter((b) => b.left).map((b) => b.left), `${who.name} owes`);
      const lines = await get(`/customers/${who.id}/statement`);
      assert.equal(sum(lines, (l) => (l.type === 'PAYMENT' ? -c(l.amount) : c(l.amount))), owes(mine), `${who.name} statement`);
    }
    const toPay = await get('/supplier-bills');
    for (const s of [farm, store]) assert.equal(sum(toPay.filter((b) => b.supplierId === s.id), (b) => c(b.left)), owes(s), `owed to ${s.name}`);
    await checkStock();
  }

  // ---- The reports of the whole week, against the books
  const { sales, items: byItem, losses, wastage } = await get(`/reports?from=${date(-DAYS + 1)}&to=${date(0)}`);
  const lines = history.flatMap((d) => d.lines);
  const costOf = (list) => sum(list, (l) => times(l.qty, l.unitCost));
  assert.deepEqual(
    sales.map((s) => [s.date, s.bills, c(s.total), c(s.cash), c(s.card), c(s.credit), c(s.discount), c(s.rounding), c(s.cost)]).sort(),
    history.map((d) => [date(d.n - DAYS + 1), d.bills, d.cash + d.card + d.credit, d.cash, d.card, d.credit, d.discount, d.rounding, costOf(d.lines)]),
  );
  for (const i of items) {
    const mine = lines.filter((l) => l.i === i);
    const row = byItem.find((r) => r.itemId === i.id);
    assert.deepEqual([g(row.qty), c(row.total), c(row.cost)], [sum(mine, (l) => l.qty), sum(mine, (l) => l.total), costOf(mine)], `report of ${i.name}`);
  }
  assert.deepEqual(losses.map((l) => [g(l.used), g(l.made)]), [...history].reverse().map((d) => [d.used, d.made]));
  assert.equal(sum(wastage, (w) => c(w.cost)), sum(history, (d) => d.waste));

  // ---- Nothing is open, and the bell knows who is late
  const last = DAYS - 1;
  const titles = (await get('/notifications')).map((x) => x.title);
  for (const [people, words] of [[credits, (p) => `${p.name} is overdue`], [[farm, store], (p) => `Pay ${p.name}`]]) {
    for (const p of people) {
      const soon = people === credits ? -1 : 3;
      assert.equal(titles.includes(words(p)), p.bills.some((b) => b.left && b.due - last <= soon), words(p));
    }
  }
  assert.equal((await get('/days')).length, DAYS);
  const all = await prisma.bill.findMany({ where: { kind: 'SALE' }, orderBy: { bill_no: 'asc' } });
  assert.deepEqual(all.map((b) => b.bill_no), all.map((_, i) => i + 1), 'bill numbers have no gaps');
  const profit = sum(history, (d) => d.cash + d.card + d.credit - costOf(d.lines) - d.waste);
  console.log(`${all.length} bills, sales Rs. ${rs(sum(history, (d) => d.cash + d.card + d.credit))}, profit Rs. ${rs(profit)}`);
});
