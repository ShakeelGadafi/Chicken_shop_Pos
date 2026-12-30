import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { env } from '../config/env.js';
import { AppError } from '../middleware/error.js';
import { checkPhoto } from './item.service.js';

const TEN_MINUTES = 10 * 60_000;
// shortcut: kept in memory, so a restart ends the codes. Move it to the database if the backend ever runs as more than one copy.
const waiting = new Map(); // code: { userId, until, photo }

const ended = () => new AppError(404, 'CODE_ENDED', 'This code has ended. Make a new one on the computer.');

/** The address of this PC in the shop's network. Nothing is sent: the socket only asks which address it would use. */
const networkAddress = () =>
  new Promise((resolve) => {
    const socket = createSocket('udp4');
    socket.connect(53, '8.8.8.8', (err) => {
      const address = err ? null : socket.address().address;
      socket.close();
      resolve(address);
    });
  });

/** A code for one photo from a phone, which has no login. A person has one code at a time, so photos do not pile up here. */
export const askForPhoto = async (req) => {
  const code = randomBytes(16).toString('base64url');
  for (const [key, w] of waiting) if (w.userId === req.user.id || w.until < Date.now()) waiting.delete(key);
  waiting.set(code, { userId: req.user.id, until: Date.now() + TEN_MINUTES, photo: null });

  let base = `${req.protocol}://${req.get('host')}`; // hosted: the phone uses the same address as the computer
  if (env.PHONE_PORT) {
    const address = await networkAddress();
    if (!address) throw new AppError(409, 'NO_NETWORK', 'This computer is not on the Wi-Fi. Connect it, or upload an image.');
    base = `http://${address}:${env.PHONE_PORT}`;
  } else if (env.HOST === '127.0.0.1') {
    throw new AppError(409, 'NO_PHONE_PORT', 'Scanning with a phone is turned off on this computer. Upload an image instead.');
  }
  // After the #, so the code is never in a log.
  return { code, url: `${base}/phone/#${code}` };
};

/** For the computer: the photo, or null while it has not come yet. */
export const takePhoto = (req, code) => {
  const w = waiting.get(code);
  if (w?.userId !== req.user.id || w.until < Date.now()) throw ended();
  if (w.photo) waiting.delete(code);
  return w.photo;
};

/** For the phone */
export const checkCode = (code) => {
  const w = waiting.get(code);
  if (!w || w.photo || w.until < Date.now()) throw ended();
  return w;
};
export const sendPhoto = (code, photo) => {
  const w = checkCode(code);
  checkPhoto(photo);
  w.photo = photo;
};
