// Set a new PIN for a user, when nobody can log in to do it from the Staff page.
// Run on a PC that has backend/.env and node_modules: node scripts/reset-pin.js
// You type the new PIN here; it is never shown to anyone else.
import { createInterface } from 'node:readline/promises';
import { existsSync } from 'node:fs';
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

if (existsSync('.env')) process.loadEnvFile('.env');
const prisma = new PrismaClient();
const io = createInterface({ input: process.stdin, output: process.stdout });

try {
  const host = new URL(process.env.DATABASE_URL).host;
  console.log(`\nDatabase: ${host}\n`);

  const users = await prisma.user.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, role: true, is_active: true } });
  if (!users.length) throw new Error('This database has no users.');
  for (const u of users) console.log(`  ${u.id}. ${u.name} (${u.role})${u.is_active ? '' : ' - switched off'}`);

  const id = Number(await io.question('\nWhich user number? '));
  const target = users.find((u) => u.id === id);
  if (!target) throw new Error('No user with that number.');

  const pin = (await io.question(`New 4-digit PIN for ${target.name}: `)).trim();
  if (!/^\d{4}$/.test(pin)) throw new Error('A PIN must be exactly 4 digits.');

  // The PIN alone logs a person in, so no two users may share one.
  const others = await prisma.user.findMany({ where: { id: { not: id } }, select: { pin_hash: true } });
  for (const o of others) if (await bcrypt.compare(pin, o.pin_hash)) throw new Error('Another user already has that PIN. Pick a different one.');

  if ((await io.question(`Set this as ${target.name}'s PIN? (yes/no) `)).trim().toLowerCase() !== 'yes') throw new Error('Cancelled. Nothing changed.');

  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { pin_hash: await bcrypt.hash(pin, 10), failed_pins: 0, locked_until: null, is_active: true } }),
    prisma.refreshToken.deleteMany({ where: { user_id: id } }),
  ]);
  console.log(`\nDone. ${target.name} can now log in with the new PIN.\n`);
} catch (e) {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
} finally {
  io.close();
  await prisma.$disconnect();
}
