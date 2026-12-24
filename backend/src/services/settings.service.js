import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { changesOf } from '../logic/history.js';
import { AppError } from '../middleware/error.js';
import { logEdit } from './activity.service.js';

const withItem = { whole_chicken_item: { select: { name: true } } };
const FIELDS = [
  ['Shop name', (s) => s.shop_name],
  ['Address', (s) => s.address],
  ['Phone', (s) => s.phone],
  ['Receipt footer', (s) => s.receipt_footer],
  ['Print a receipt after every sale', (s) => s.print_after_sale],
  ['Whole chicken item', (s) => s.whole_chicken_item?.name],
  ['Normal cutting loss', (s) => `${s.normal_loss_pct}%`],
  ['Warn above normal by', (s) => `${s.loss_warn_points} points`],
  ['Owner PIN above normal by', (s) => `${s.loss_pin_points} points`],
  ['Cash difference that needs a reason', (s) => rs(s.cash_diff_limit)],
];

const toSettings = (s) => ({
  shopName: s.shop_name,
  address: s.address,
  phone: s.phone,
  receiptFooter: s.receipt_footer,
  printAfterSale: s.print_after_sale,
  wholeChickenItemId: s.whole_chicken_item_id,
  normalLossPct: s.normal_loss_pct,
  lossWarnPoints: s.loss_warn_points,
  lossPinPoints: s.loss_pin_points,
  cashDiffLimit: s.cash_diff_limit,
});

export const getSettings = async () => toSettings(await prisma.settings.findUniqueOrThrow({ where: { id: 1 } }));

export const updateSettings = (b, by) =>
  prisma.$transaction(async (tx) => {
    const old = await tx.settings.findUniqueOrThrow({ where: { id: 1 }, include: withItem });
    if (old.whole_chicken_item_id !== b.wholeChickenItemId) {
      await tx.item.updateMany({ where: { chicken_role: 'WHOLE' }, data: { chicken_role: null } });
      if (b.wholeChickenItemId) {
        const { count } = await tx.item.updateMany({
          where: { id: b.wholeChickenItemId, unit: 'KG', is_active: true },
          data: { chicken_role: 'WHOLE' },
        });
        if (!count) throw new AppError(400, 'WHOLE_CHICKEN', 'The whole chicken item must be sold by kg and be active.');
      }
    }
    const saved = await tx.settings.update({
      where: { id: 1 },
      include: withItem,
      data: {
        shop_name: b.shopName,
        address: b.address,
        phone: b.phone,
        receipt_footer: b.receiptFooter,
        print_after_sale: b.printAfterSale,
        whole_chicken_item_id: b.wholeChickenItemId,
        normal_loss_pct: b.normalLossPct,
        loss_warn_points: b.lossWarnPoints,
        loss_pin_points: b.lossPinPoints,
        cash_diff_limit: b.cashDiffLimit,
      },
    });
    await logEdit(by, { action: 'settings', summary: 'Changed shop settings', changes: changesOf(FIELDS, old, saved) }, tx);
    return toSettings(saved);
  });
