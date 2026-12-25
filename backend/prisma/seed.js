// First data for an empty database. Demo PINs are for development only.
import '../src/config/env.js';
import bcrypt from 'bcrypt';
import { prisma } from '../src/config/prisma.js';
import { CASHIER_PAGES, CASHIER_PRESET, PAGES, PERMISSIONS } from '../src/logic/permissions.js';

const hosted = !/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL);
const pins = new Set();
const pinFor = (name, demo) => {
  const pin = process.env[name] ?? (hosted ? '' : demo);
  if (!/^\d{4}$/.test(pin)) throw new Error(`Set ${name} to a 4-digit PIN before seeding a hosted database`);
  if (pins.has(pin)) throw new Error(`${name} is the same as another PIN. The PIN alone logs a person in, so each must be different`);
  pins.add(pin);
  return bcrypt.hash(pin, 10);
};

// name, category, unit, sell price, cost price, opening stock, low level, chicken role, tracks expiry
const items = [
  ['Chicken skinless', 'Chicken', 'KG', '1150', '920', '42.5', '15', 'WHOLE'],
  ['Chicken with skin', 'Chicken', 'KG', '1050', '840', '0', '0'],
  ['Chicken breast', 'Chicken', 'KG', '1650', '1300', '0', '0', 'PART'],
  ['Chicken leg', 'Chicken', 'KG', '1350', '1060', '0', '0', 'PART'],
  ['Chicken wings', 'Chicken', 'KG', '1100', '860', '0', '0', 'PART'],
  ['Boneless chicken', 'Chicken', 'KG', '1900', '1490', '0', '0', 'PART'],
  ['Chicken liver', 'Chicken', 'KG', '750', '590', '0', '0', 'PART'],
  ['Gizzard', 'Chicken', 'KG', '800', '630', '0', '0', 'PART'],
  ['Chicken sausages 500g', 'Frozen', 'PACK', '890', '720', '24', '10', null, true],
  ['Chicken nuggets 400g', 'Frozen', 'PACK', '1050', '860', '3', '5', null, true],
  ['Eggs', 'Grocery', 'EACH', '48', '41', '260', '60'],
  ['Basmati rice', 'Grocery', 'KG', '560', '470', '38', '10'],
  ['Red dhal', 'Grocery', 'KG', '310', '255', '22', '10'],
  ['Sugar', 'Grocery', 'KG', '270', '235', '45', '10'],
  ['Red onions', 'Grocery', 'KG', '380', '300', '12', '5'],
  ['Potatoes', 'Grocery', 'KG', '360', '290', '18', '5'],
  ['Curry powder 100g', 'Grocery', 'PACK', '320', '260', '30', '10', null, true],
  ['Coconut oil 1L', 'Grocery', 'BOTTLE', '950', '810', '16', '6', null, true],
  ['Bread', 'Grocery', 'EACH', '160', '135', '14', '5', null, true],
];

const hashes = await Promise.all([
  pinFor('SEED_OWNER_PIN', '1234'),
  pinFor('SEED_CASHIER1_PIN', '1111'),
  pinFor('SEED_CASHIER2_PIN', '2222'),
]);

await prisma.$transaction(
  async (tx) => {
    if (await tx.user.count()) throw new Error('This database already has users. Nothing was changed.');

    const owner = await tx.user.create({
      data: { name: 'Kasun Silva', role: 'OWNER', pin_hash: hashes[0], permissions: Object.keys(PERMISSIONS), pages: Object.keys(PAGES), discount_limit_pct: 100 },
    });
    await tx.user.createMany({
      data: ['Nimal Perera', 'Dilani R.'].map((name, i) => ({
        name,
        role: 'CASHIER',
        pin_hash: hashes[i + 1],
        permissions: CASHIER_PRESET,
        pages: CASHIER_PAGES,
        discount_limit_pct: 2,
      })),
    });

    await tx.category.createMany({ data: ['Chicken', 'Frozen', 'Grocery'].map((name, sort) => ({ name, sort })) });
    const categories = Object.fromEntries((await tx.category.findMany()).map((c) => [c.name, c.id]));
    const saved = await tx.item.createManyAndReturn({
      data: items.map(([name, category, unit, sell_price, cost_price, stock_qty, low_stock_level, chicken_role, track_expiry], i) => ({
        code: String(101 + i), name, category_id: categories[category], unit, sell_price, cost_price, stock_qty, low_stock_level, chicken_role, track_expiry, daily_price: unit === 'KG',
      })),
    });
    await tx.stockMovement.createMany({
      data: saved
        .filter((i) => !i.stock_qty.isZero())
        .map((i) => ({ item_id: i.id, qty: i.stock_qty, type: 'ADJUST', reason: 'Opening stock', unit_cost: i.cost_price, user_id: owner.id })),
    });

    await tx.priceChange.createMany({ data: saved.map((i) => ({ item_id: i.id, price: i.sell_price, user_id: owner.id })) });

    await tx.settings.create({
      data: {
        shop_name: 'Hilltop Chicken & Grocery',
        receipt_footer: 'Thank you. Come again.',
        whole_chicken_item_id: saved.find((i) => i.chicken_role === 'WHOLE').id,
      },
    });
  },
  { timeout: 30_000 },
);
await prisma.$disconnect();
console.log('Seeded: 3 users, 3 categories, 19 items.');
