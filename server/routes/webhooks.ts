import express, { Router } from 'express';
import { onPaymentEvent } from '../billing';
import { safeEqual, validSignature } from '../crypto';
import { receive, whatsappReady } from '../whatsapp';

export const webhookRouter = Router();

// Signatures cover the exact bytes sent, so these routes read the body raw.
const raw = express.raw({ type: '*/*', limit: '2mb' });

webhookRouter.get('/webhooks/whatsapp', (req, res) => {
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  const ok = expected && req.query['hub.mode'] === 'subscribe' && safeEqual(String(req.query['hub.verify_token'] ?? ''), expected);
  if (!ok) return res.sendStatus(403);
  res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
});

webhookRouter.post('/webhooks/whatsapp', raw, (req, res) => {
  const signature = String(req.headers['x-hub-signature-256'] ?? '').replace(/^sha256=/, '');
  if (!whatsappReady() || !Buffer.isBuffer(req.body) || !validSignature(req.body, process.env.WHATSAPP_APP_SECRET!.trim(), signature)) return res.sendStatus(403);
  const body = JSON.parse(req.body.toString('utf8'));
  // Meta expects a quick answer; replies are written after it.
  res.sendStatus(200);
  receive(body).catch((err) => console.error('[whatsapp] webhook failed:', err));
});

webhookRouter.post('/webhooks/razorpay', raw, (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  const signature = String(req.headers['x-razorpay-signature'] ?? '');
  if (!secret || !Buffer.isBuffer(req.body) || !validSignature(req.body, secret, signature)) return res.sendStatus(403);
  onPaymentEvent(JSON.parse(req.body.toString('utf8')));
  res.sendStatus(200);
});
