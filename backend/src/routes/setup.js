import express, { Router } from 'express';
import { rs } from '../logic/billing.js';
import * as schema from '../logic/schemas.js';
import { authorize, requirePermission } from '../middleware/permission.js';
import { checkId, validate } from '../middleware/validate.js';
import * as items from '../services/item.service.js';
import * as parties from '../services/party.service.js';
import * as settings from '../services/settings.service.js';
import * as users from '../services/user.service.js';

export const setup = Router();
setup.param('id', checkId);

const editItems = requirePermission('master.items', 'Change items and prices');
const editParties = requirePermission('master.parties', 'Change customers and suppliers');
const by = (req) => ({ actor: req.user, allowedBy: req.allowedBy });

// Checked before the permission, so nobody types the owner PIN only to be told the form is wrong.
const { itemSchema, pricesSchema, categorySchema, customerSchema, supplierSchema } = schema;

setup.get('/items', async (req, res) => res.json(await items.listItems(req.user)));
setup.post('/items', validate(itemSchema), editItems, async (req, res) => {
  res.status(201).json(await items.createItem(req.body, by(req)));
});
setup.get('/items/prices/yesterday', async (req, res) => res.json(await items.yesterdayPrices()));
setup.put('/items/prices', validate(pricesSchema), async (req, res) => {
  await items.refuseAbovePrinted(req.body.prices);
  const changes = await items.describePrices(req.body.prices);
  req.allowedBy = await authorize(req, [{ action: 'master.items', summary: changes ? `Change prices. ${changes}` : "Keep today's prices as they are" }]);
  await items.updatePrices(req.body.prices, by(req));
  res.sendStatus(204);
});
setup.put('/items/:id', validate(itemSchema), async (req, res) => {
  const id = Number(req.params.id);
  const price = await items.describePrices([{ id, price: req.body.sellPrice }]);
  req.allowedBy = await authorize(req, [{ action: 'master.items', summary: price ? `Change an item. ${price}` : `Change ${req.body.name}` }]);
  res.json(await items.updateItem(id, req.body, by(req)));
});
setup.get('/items/:id/prices', async (req, res) => res.json(await items.priceHistory(Number(req.params.id))));
setup.put('/items/:id/photo', editItems, express.raw({ type: 'image/jpeg', limit: '500kb' }), async (req, res) => {
  res.json(await items.savePhoto(Number(req.params.id), req.body, by(req)));
});

setup.get('/categories', async (req, res) => res.json(await items.listCategories()));
setup.post('/categories', validate(categorySchema), editItems, async (req, res) => {
  res.status(201).json(await items.createCategory(req.body, by(req)));
});
setup.put('/categories/:id', validate(categorySchema), editItems, async (req, res) => {
  res.json(await items.renameCategory(Number(req.params.id), req.body, by(req)));
});
setup.delete('/categories/:id', editItems, async (req, res) => {
  await items.deleteCategory(Number(req.params.id), by(req));
  res.sendStatus(204);
});

setup.get('/customers', async (req, res) => res.json(await parties.listCustomers(req.till)));
setup.post('/customers', validate(customerSchema), async (req, res) => {
  const { name, creditLimit } = req.body;
  req.allowedBy = await authorize(req, [{ action: 'master.parties', summary: `Add credit customer ${name} with a limit of ${rs(creditLimit)}` }]);
  res.status(201).json(await parties.createCustomer(req.body, by(req), req.till));
});
setup.put('/customers/:id', validate(customerSchema), editParties, async (req, res) => {
  res.json(await parties.updateCustomer(Number(req.params.id), req.body, by(req), req.till));
});

setup.get('/suppliers', async (req, res) => res.json(await parties.listSuppliers()));
setup.post('/suppliers', validate(supplierSchema), editParties, async (req, res) => {
  res.status(201).json(await parties.createSupplier(req.body, by(req)));
});
setup.put('/suppliers/:id', validate(supplierSchema), editParties, async (req, res) => {
  res.json(await parties.updateSupplier(Number(req.params.id), req.body, by(req)));
});

// Staff and settings are for the owner only: see middleware/pages.js.
setup.get('/users', async (req, res) => res.json(await users.listUsers()));
setup.post('/users', validate(schema.newUserSchema), async (req, res) => {
  res.status(201).json(await users.createUser(req.body, by(req)));
});
setup.put('/users/:id', validate(schema.userSchema), async (req, res) => {
  res.json(await users.updateUser(Number(req.params.id), req.body, by(req)));
});

setup.get('/settings', async (req, res) => res.json(await settings.getSettings()));
setup.put('/settings', validate(schema.settingsSchema), async (req, res) => {
  res.json(await settings.updateSettings(req.body, by(req)));
});
