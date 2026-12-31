import { randomUUID } from 'crypto';
import { audit, one, run, transaction } from './db';
import { firmById, type Firm } from './firms';

const key = () => process.env.RAZORPAY_KEY_ID?.trim() ?? '';
const secret = () => process.env.RAZORPAY_KEY_SECRET?.trim() ?? '';

export function priceInr(): number | null {
  const raw = Number(process.env.GAVEL_PRICE_INR);
  return raw > 0 ? raw : null;
}

export function periodDays(): number {
  const raw = Number(process.env.GAVEL_PRICE_DAYS);
  return Number.isInteger(raw) && raw > 0 ? raw : 30;
}

export const paymentsReady = () => Boolean(key() && secret() && process.env.RAZORPAY_WEBHOOK_SECRET?.trim() && priceInr());

/** Opens a Razorpay payment page for one period and returns its address. */
export async function createPayment(firm: Firm): Promise<string> {
  const price = priceInr();
  if (!paymentsReady() || !price) throw new Error('Payments are not set up yet.');
  const amount = Math.round(price * 100);
  const days = periodDays();
  const back = process.env.PUBLIC_URL?.trim().replace(/\/$/, '');
  const res = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${key()}:${secret()}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount,
      currency: 'INR',
      description: `Gavel intake desk, ${days} days`,
      reference_id: `gavel_${randomUUID().replace(/-/g, '')}`,
      ...(back ? { callback_url: `${back}/desk?view=account`, callback_method: 'get' } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; short_url?: string };
  if (!res.ok || !body.id || !body.short_url) {
    console.error(`[billing] payment link failed (${res.status})`);
    throw new Error('The payment page could not be opened. Please try again.');
  }
  run(
    "INSERT INTO payments (link_id, firm_id, amount, days, status, created_at) VALUES (?, ?, ?, ?, 'created', ?)",
    body.id, firm.id, amount, days, new Date().toISOString(),
  );
  return body.short_url;
}

/** Called once the signature is verified. Repeated deliveries of one payment add time only once. */
export function onPaymentEvent(body: { event?: string; payload?: { payment_link?: { entity?: { id?: string; amount_paid?: number } } } }): void {
  const link = body.payload?.payment_link?.entity;
  if (body.event !== 'payment_link.paid' || !link?.id) return;
  const linkId = link.id;
  transaction(() => {
    const payment = one<{ firm_id: string; amount: number; days: number }>("SELECT firm_id, amount, days FROM payments WHERE link_id = ? AND status = 'created'", linkId);
    const firm = payment && firmById(payment.firm_id);
    if (!payment || !firm || (link.amount_paid ?? 0) < payment.amount) return;
    const from = Math.max(Date.now(), new Date(firm.paidUntil).getTime());
    const until = new Date(from + payment.days * 86_400_000).toISOString();
    run("UPDATE payments SET status = 'paid', paid_at = ? WHERE link_id = ?", new Date().toISOString(), linkId);
    run('UPDATE firms SET paid_until = ? WHERE id = ?', until, firm.id);
    audit(firm.id, 'Razorpay', 'Payment received', `₹${payment.amount / 100}, paid until ${until.slice(0, 10)}`);
  });
}
