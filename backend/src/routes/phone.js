import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import helmet from 'helmet';
import * as phonePhotos from '../services/phone-photo.service.js';

/** The page a phone opens from the QR code. It has no login: the code in the address lets it send one photo, and nothing else. */
export const phone = Router();

// Without upgrade-insecure-requests, which breaks the page on the shop's own network.
const own = ["'self'"];
phone.use(
  helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { 'default-src': ["'none'"], 'script-src': own, 'style-src': own, 'connect-src': own, 'img-src': ['blob:'], 'base-uri': ["'none'"], 'form-action': ["'none'"], 'frame-ancestors': ["'none'"] } },
  }),
);
phone.use(express.static(fileURLToPath(new URL('../phone', import.meta.url))));

phone.post(
  '/:code',
  (req, res, next) => {
    phonePhotos.checkCode(req.params.code); // before the photo is read, as anyone can call this
    next();
  },
  express.raw({ type: 'image/jpeg', limit: '2mb' }),
  (req, res) => {
    phonePhotos.sendPhoto(req.params.code, req.body);
    res.sendStatus(204);
  },
);
