import express, { Router } from 'express';
import * as schema from '../logic/schemas.js';
import { authorize, requirePermission } from '../middleware/permission.js';
import { validate } from '../middleware/validate.js';
import * as items from '../services/item.service.js';
import * as parties from '../services/party.service.js';
import * as settings from '../services/settings.service.js';
import * as users from '../services/user.service.js';

export const setup = Router();

const editItems = requirePermission('master.items', 'Change items and prices');
const editParties = requirePermission('master.parties', 'Change customers and suppliers');
const editUsers = requirePermission('master.users', 'Open or change users');
const editSettings = requirePermission('master.users', 'Change shop settings');
const by = (req) => ({ actor: req.user, allowedBy: req.allowedBy });

// Checked before the permission, so nobody types the owner PIN only to be told the form is wrong.
const { itemSchema, pricesSchema, categorySchema, customerSchema, supplierSchema } = schema;

setup.get('/items', async (req, res) => res.json(await items.listItems(req.user)));
setup.post('/items', validate(itemSchema), editItems, async (req, res) => {
  res.status(201).json(await items.createItem(req.body, req.user));
});
setup.get('/items/prices/yesterday', async (req, res) => res.json(await items.yesterdayPrices()));
setup.get('/items/costs/expected', async (req, res) => res.json(items.canSeeCost(req.user) ? await items.expectedCosts() : {}));
setup.put('/items/prices', validate(pricesSchema), async (req, res) => {
  await items.refuseAbovePrinted(req.body.prices);
  const changes = await items.describePrices(req.body.prices);
  await authorize(req, [{ action: 'master.items', summary: changes ? `Change prices. ${changes}` : "Keep today's prices as they are" }]);
  await items.updatePrices(req.body.prices, req.user);
  res.sendStatus(204);
});
setup.put('/items/:id', validate(itemSchema), async (req, res) => {
  const id = Number(req.params.id);
  const price = await items.describePrices([{ id, price: req.body.sellPrice }]);
  await authorize(req, [{ action: 'master.items', summary: price ? `Change an item. ${price}` : `Change ${req.body.name}` }]);
  res.json(await items.updateItem(id, req.body, req.user));
});
setup.get('/items/:id/prices', async (req, res) => res.json(await items.priceHistory(Number(req.params.id))));
setup.put('/items/:id/photo', editItems, express.raw({ type: 'image/jpeg', limit: '500kb' }), async (req, res) => {
  res.json(await items.savePhoto(Number(req.params.id), req.body, req.user));
});

setup.get('/categories', async (req, res) => res.json(await items.listCategories()));
setup.post('/categories', validate(categorySchema), editItems, async (req, res) => {
  res.status(201).json(await items.createCategory(req.body));
});
setup.put('/categories/:id', validate(categorySchema), editItems, async (req, res) => {
  res.json(await items.renameCategory(Number(req.params.id), req.body));
});
setup.delete('/categories/:id', editItems, async (req, res) => {
  await items.deleteCategory(Number(req.params.id));
  res.sendStatus(204);
});

setup.get('/customers', async (req, res) => res.json(await parties.listCustomers()));
setup.post('/customers', validate(customerSchema), editParties, async (req, res) => {
  res.status(201).json(await parties.createCustomer(req.body));
});
setup.put('/customers/:id', validate(customerSchema), editParties, async (req, res) => {
  res.json(await parties.updateCustomer(Number(req.params.id), req.body));
});

setup.get('/suppliers', async (req, res) => res.json(await parties.listSuppliers()));
setup.post('/suppliers', validate(supplierSchema), editParties, async (req, res) => {
  res.status(201).json(await parties.createSupplier(req.body));
});
setup.put('/suppliers/:id', validate(supplierSchema), editParties, async (req, res) => {
  res.json(await parties.updateSupplier(Number(req.params.id), req.body));
});

setup.get('/users', editUsers, async (req, res) => res.json(await users.listUsers()));
setup.post('/users', validate(schema.newUserSchema), editUsers, async (req, res) => {
  res.status(201).json(await users.createUser(req.body, by(req)));
});
setup.put('/users/:id', validate(schema.userSchema), editUsers, async (req, res) => {
  res.json(await users.updateUser(Number(req.params.id), req.body, by(req)));
});

setup.get('/settings', async (req, res) => res.json(await settings.getSettings()));
setup.put('/settings', validate(schema.settingsSchema), editSettings, async (req, res) => {
  res.json(await settings.updateSettings(req.body));
});
