import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';

Object.assign(process.env, {
  GAVEL_DB: ':memory:',
  SIGNUP_CODE: 'let-me-in',
  APP_SECRET: 'x'.repeat(40),
  WHATSAPP_APP_SECRET: 'wa-secret',
  WHATSAPP_VERIFY_TOKEN: 'wa-verify',
  RAZORPAY_KEY_ID: 'rzp_test',
  RAZORPAY_KEY_SECRET: 'rzp-secret',
  RAZORPAY_WEBHOOK_SECRET: 'rzp-hook',
  GAVEL_PRICE_INR: '4999',
  RATE_LIMIT_PER_10MIN: '1000',
  DEMO_MODE: 'true',
});

const { createApi } = await import('../server/app');
const { run, one } = await import('../server/db');
const { setUpDemo } = await import('../server/demo');
const { listLeads } = await import('../server/leads');
const { firmBySlug } = await import('../server/firms');

const realFetch = globalThis.fetch;
const server = createApi().listen(0);
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

/** Every call the server makes to the outside world lands here instead. */
let outbound: { url: string; body: string }[] = [];
let modelReply: (body: any) => string = () => 'Noted.';
globalThis.fetch = (async (input: any, init: any) => {
  const url = String(input);
  if (url.startsWith(origin)) return realFetch(input, init);
  outbound.push({ url, body: String(init?.body ?? '') });
  if (url.includes('openrouter')) return Response.json({ model: 'm', choices: [{ message: { content: modelReply(JSON.parse(init.body)) } }] });
  if (url.includes('razorpay')) return Response.json({ id: `plink_${outbound.length}`, short_url: 'https://rzp.io/x' });
  if (url.includes('fields=display_phone_number')) return Response.json({ display_phone_number: '+91 90000 00001' });
  return Response.json({ messages: [{ id: 'sent' }] });
}) as typeof fetch;

type Reply = { status: number; body: any; cookie: string };
async function call(method: string, path: string, body?: unknown, cookie = '', headers: Record<string, string> = {}): Promise<Reply> {
  const res = await realFetch(origin + path, {
    method,
    headers: { 'Content-Type': 'application/json', cookie, ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = text;
  try { parsed = JSON.parse(text); } catch { /* plain text */ }
  return { status: res.status, body: parsed, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
}

const signup = (firmName: string, email: string) =>
  call('POST', '/api/auth/signup', { code: 'let-me-in', firmName, name: 'Owner', email, password: 'correct-horse' });

const client = { fullName: 'Rahul Sharma', phone: '+91 98765 43211', email: 'rahul@example.com', consentStore: true };
let a = '';
let b = '';

before(async () => {
  await setUpDemo();
  a = (await signup('Alpha Law', 'a@alpha.in')).cookie;
  b = (await signup('Beta Legal', 'b@beta.in')).cookie;
});
beforeEach(() => {
  outbound = [];
  delete process.env.OPENROUTER_API_KEY;
  modelReply = () => 'Noted.';
});
after(() => server.close());

test('nothing in the desk API answers without a session', async () => {
  for (const [method, path] of [
    ['GET', '/api/leads'], ['GET', '/api/config'], ['GET', '/api/status'], ['GET', '/api/kb/documents'], ['GET', '/api/account'],
    ['POST', '/api/config'], ['POST', '/api/leads'], ['POST', '/api/chat'], ['POST', '/api/kb/search'], ['POST', '/api/account/ai'],
    ['DELETE', '/api/leads/lead_demo_1'],
  ]) {
    assert.equal((await call(method, path, method === 'GET' ? undefined : {})).status, 401, `${method} ${path}`);
  }
  assert.equal((await call('GET', '/api/leads', undefined, 'gavel_session=made-up')).status, 401);
});

test('sign-up needs the code, sign-in needs the password, sign-out ends the session', async () => {
  assert.equal((await call('POST', '/api/auth/signup', { code: 'wrong', firmName: 'X', name: 'X', email: 'x@x.in', password: 'long-enough-1' })).status, 403);
  assert.equal((await call('POST', '/api/auth/login', { email: 'a@alpha.in', password: 'nope' })).status, 401);
  const { cookie } = await call('POST', '/api/auth/login', { email: 'A@alpha.in', password: 'correct-horse' });
  assert.equal((await call('GET', '/api/leads', undefined, cookie)).status, 200);
  await call('POST', '/api/auth/logout', {}, cookie);
  assert.equal((await call('GET', '/api/leads', undefined, cookie)).status, 401);
  assert.equal((await call('POST', '/api/auth/logout', {}, a, { 'sec-fetch-site': 'cross-site' })).status, 403);
});

test('one firm cannot see, change or delete another firm\'s files', async () => {
  const sent = await call('POST', '/api/public/alpha-law/intake/form', { ...client, coreIssue: 'My employer withheld wages.' });
  assert.equal(sent.status, 201);
  const { id } = sent.body.session;
  assert.equal((await call('GET', '/api/leads', undefined, a)).body.length, 1);
  assert.deepEqual((await call('GET', '/api/leads', undefined, b)).body, []);
  assert.equal((await call('GET', `/api/leads/${id}/conflicts`, undefined, b)).status, 404);
  assert.equal((await call('POST', `/api/leads/${id}/notes`, { notes: 'x' }, b)).status, 404);
  assert.equal((await call('POST', `/api/leads/${id}/evaluate`, {}, b)).status, 404);
  assert.equal((await call('DELETE', `/api/leads/${id}`, undefined, b)).status, 404);
  assert.equal((await call('GET', `/api/public/beta-legal/intake/${id}`)).status, 404);
  // Reusing the id creates a separate file in the other firm and leaves the first untouched.
  await call('POST', '/api/leads', { id, fullName: 'Intruder' }, b);
  assert.equal((await call('GET', '/api/leads', undefined, a)).body[0].fullName, 'Rahul Sharma');
  await call('DELETE', `/api/leads/${id}`, undefined, b);
  assert.equal((await call('GET', '/api/leads', undefined, a)).body.length, 1);
});

test('the client only receives client-safe fields', async () => {
  const { body } = await call('POST', '/api/public/alpha-law/intake/form', { ...client, coreIssue: 'Dispute over a flat.', opposingParty: 'Rahul Sharma' });
  assert.deepEqual(Object.keys(body), ['session']);
  assert.doesNotMatch(JSON.stringify(body), /priority|recommendedAction|flagged|advocate-only/i);
});

test('nothing is kept without consent', async () => {
  const before = (await call('GET', '/api/leads', undefined, a)).body.length;
  assert.equal((await call('POST', '/api/public/alpha-law/intake/form', { ...client, consentStore: false, coreIssue: 'x' })).status, 400);
  assert.equal((await call('POST', '/api/public/alpha-law/intake/start', { ...client, consentStore: 'yes' })).status, 400);
  assert.equal((await call('GET', '/api/leads', undefined, a)).body.length, before);
});

test('members work files but cannot change settings, and must replace a temporary password', async () => {
  const added = await call('POST', '/api/account/team', { name: 'Junior', email: 'j@alpha.in' }, a);
  const temp = added.body.temporaryPassword;
  const { cookie } = await call('POST', '/api/auth/login', { email: 'j@alpha.in', password: temp });
  assert.equal((await call('GET', '/api/leads', undefined, cookie)).status, 403);
  const changed = await call('POST', '/api/auth/password', { current: temp, next: 'my-own-password' }, cookie);
  assert.equal((await call('GET', '/api/leads', undefined, cookie)).status, 401, 'old session ends');
  assert.equal((await call('GET', '/api/leads', undefined, changed.cookie)).status, 200);
  assert.equal((await call('POST', '/api/config', { firmName: 'Z' }, changed.cookie)).status, 403);
  assert.equal((await call('GET', '/api/account', undefined, changed.cookie)).status, 403);
  const { team } = (await call('GET', '/api/account', undefined, a)).body;
  const junior = team.find((p: any) => p.name === 'Junior');
  assert.equal((await call('DELETE', `/api/account/team/${junior.id}`, undefined, b)).status, 404);
  await call('DELETE', `/api/account/team/${junior.id}`, undefined, a);
  assert.equal((await call('GET', '/api/leads', undefined, changed.cookie)).status, 401);
});

const chat = async (consentAi: boolean, ...messages: string[]) => {
  let { session } = (await call('POST', '/api/public/alpha-law/intake/start', { ...client, consentAi })).body;
  for (const content of messages) session = (await call('POST', `/api/public/alpha-law/intake/${session.id}/reply`, { content })).body.session;
  return session;
};
const extraction = (extra: object) => JSON.stringify({ fullName: '', email: '', phone: '', coreIssue: '', opposingParty: '', matterType: '', urgency: '', completed: false, ...extra });

test('masked mode keeps personal details out of the AI request and restores them in replies', async () => {
  process.env.OPENROUTER_API_KEY = 'k';
  modelReply = (body) => (body.response_format ? extraction({ coreIssue: '[CLIENT_1] was dismissed.' }) : 'Thank you, [CLIENT_2]. Is [PHONE_1] still best? [ID_99]');
  const session = await chat(true, 'I am rahul sharma, PAN ABCDE1234F, mail me at other@mail.com. I was dismissed on 12.03.2026.');
  const ai = outbound.filter((o) => o.url.includes('openrouter'));
  assert.equal(ai.length, 2);
  for (const { body } of ai) {
    assert.doesNotMatch(body, /rahul|sharma|98765|43211|ABCDE1234F|other@mail/i);
    assert.match(body, /12\.03\.2026/);
    assert.deepEqual(JSON.parse(body).provider, { data_collection: 'deny' });
  }
  const last = session.messages.at(-1).content;
  assert.match(last, /Thank you, Rahul\. Is \+91 98765 43211 still best\?/);
  assert.doesNotMatch(last, /[[\]]/);
  assert.equal((await call('GET', '/api/leads', undefined, a)).body.at(-1).coreIssue, 'Rahul Sharma was dismissed.');
});

test('the other side is masked once named in answer to the question', async () => {
  process.env.OPENROUTER_API_KEY = 'k';
  modelReply = (body) => (body.response_format ? extraction({}) : 'Who are you in a dispute with? I need the name of the other side.');
  await chat(true, 'I was not paid for three months.', 'bharat logistics pvt ltd');
  await chat(true, 'My employer Bharat Logistics has not paid me for three months.');
  assert.doesNotMatch(outbound.map((o) => o.body).join(), /bharat|logistics/i);
});

test('no AI call is made without the client\'s consent, after withdrawal, or when the firm says no', async () => {
  process.env.OPENROUTER_API_KEY = 'k';
  const plain = await chat(false, 'I was not paid.');
  assert.ok(plain.messages.length >= 3, 'fixed questions still answer');
  await call('POST', '/api/public/alpha-law/intake/form', { ...client, coreIssue: 'Unpaid wages', followUp: 'ai_whatsapp' });
  const id = listLeads(firmBySlug('alpha-law')!.id).at(-1)!.id;
  await call('POST', `/api/leads/${id}/evaluate`, {}, a);
  assert.equal(outbound.length, 0);

  const { session } = (await call('POST', '/api/public/alpha-law/intake/start', { ...client, consentAi: true })).body;
  await call('POST', `/api/public/alpha-law/intake/${session.id}/withdraw-ai`, {});
  await call('POST', `/api/public/alpha-law/intake/${session.id}/reply`, { content: 'Hello' });
  assert.equal(outbound.length, 0);

  await call('POST', '/api/account/ai', { mode: 'off' }, a);
  await chat(true, 'I was not paid.');
  assert.equal(outbound.length, 0);
  await call('POST', '/api/account/ai', { mode: 'redacted' }, a);
});

test('a failing AI service falls back to fixed questions', async () => {
  process.env.OPENROUTER_API_KEY = 'k';
  modelReply = () => '';
  const session = await chat(true, 'I was not paid.');
  assert.equal(session.messages.at(-1).direction, 'outbound');
});

test('two quick replies both survive', async () => {
  const { session } = (await call('POST', '/api/public/alpha-law/intake/start', client)).body;
  const path = `/api/public/alpha-law/intake/${session.id}`;
  await Promise.all([call('POST', `${path}/reply`, { content: 'first' }), call('POST', `${path}/reply`, { content: 'second' })]);
  const said = (await call('GET', path)).body.session.messages.filter((m: any) => m.direction === 'inbound').map((m: any) => m.content);
  assert.deepEqual(said.sort(), ['first', 'second']);
});

const pdf = (text: string) => {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
};

test('documents are read locally, stay in their firm, and desk-only ones never reach a client chat', async () => {
  const upload = async (text: string, audience: string) => {
    const form = new FormData();
    form.append('file', new Blob([pdf(text)], { type: 'application/pdf' }), `${audience}.pdf`);
    form.append('audience', audience);
    const doc = (await (await realFetch(`${origin}/api/kb/documents`, { method: 'POST', headers: { cookie: a }, body: form })).json()) as any;
    for (let i = 0; i < 100; i += 1) {
      const now = (await call('GET', `/api/kb/documents/${doc.id}`, undefined, a)).body;
      if (now.status === 'ready') return doc.id;
      if (now.status === 'failed') throw new Error(now.error);
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('not indexed');
  };
  const secret = await upload('Tenancy eviction handling: zebra settlement figures for the partners only.', 'internal');
  await upload('Tenancy eviction handling: giraffe consultations are booked by phone.', 'client');
  assert.equal(outbound.length, 0);

  const find = (cookie: string) => call('POST', '/api/kb/search', { query: 'tenancy eviction handling' }, cookie);
  assert.equal((await find(a)).body.hits.length, 2);
  assert.equal((await find(b)).body.hits.length, 0);
  assert.equal((await call('GET', `/api/kb/documents/${secret}`, undefined, b)).status, 404);

  process.env.OPENROUTER_API_KEY = 'k';
  modelReply = (body) => (body.response_format ? extraction({}) : 'ok');
  await chat(true, 'How is a tenancy eviction handling matter dealt with?');
  const sent = outbound.map((o) => o.body).join();
  assert.match(sent, /giraffe/);
  assert.doesNotMatch(sent, /zebra/);
});

const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('hex');
const settle = () => new Promise((r) => setTimeout(r, 60));

test('WhatsApp: signature, consent first, one reply per message, then handoff to a person', async () => {
  assert.equal((await call('GET', '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify&hub.challenge=42')).body, 42);
  assert.equal((await call('GET', '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42')).status, 403);
  assert.equal((await call('POST', '/api/account/whatsapp', { phoneNumberId: '1234567', token: 'TOKEN' }, a)).status, 200);
  assert.equal((await call('POST', '/api/account/whatsapp', { phoneNumberId: '1234567', token: 'T2' }, b)).status, 409);
  assert.doesNotMatch(String(one<any>("SELECT wa_token_enc t FROM firms WHERE slug = 'alpha-law'")!.t), /TOKEN/);

  process.env.OPENROUTER_API_KEY = 'k';
  outbound = [];
  let n = 0;
  const say = async (text: string, id = `m${(n += 1)}`, secret = 'wa-secret') => {
    const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '1234567' }, messages: [{ id, from: '919811122233', type: 'text', text: { body: text } }] } }] }] });
    const res = await call('POST', '/api/webhooks/whatsapp', body, '', { 'x-hub-signature-256': `sha256=${sign(body, secret)}` });
    await settle();
    return res.status;
  };
  const replies = () => outbound.filter((o) => o.url.includes('/messages')).map((o) => JSON.parse(o.body).text.body as string);

  assert.equal(await say('forged', 'f1', 'wrong'), 403);
  assert.equal(replies().length, 0);
  await say('My landlord wants me out');
  await say('My landlord wants me out', 'm1'); // Meta delivers the same message twice
  assert.equal(replies().length, 1);
  assert.match(replies()[0], /YES.*NO.*LAWYER/s);
  await say('NO');
  assert.match(replies()[1], /full name/i);
  await say('Meena Iyer');
  assert.equal(outbound.filter((o) => o.url.includes('openrouter')).length, 0, 'NO means no AI');
  await say('LAWYER');
  const lead = listLeads(firmBySlug('alpha-law')!.id).find((l) => l.source === 'WhatsApp')!;
  assert.equal(lead.fullName, 'Meena Iyer');
  assert.equal(lead.phone, '+919811122233');
  assert.ok(lead.handoff);
  const count = replies().length;
  await say('Any news?');
  assert.equal(replies().length, count, 'a person answers after handoff');
  assert.equal((await call('GET', `/api/public/alpha-law/intake/${lead.id}`)).status, 404);
});

test('payment extends the plan once, and a lapsed plan stops AI but not enquiries', async () => {
  const until = () => new Date(firmBySlug('beta-legal')!.paidUntil).getTime();
  const start = until();
  assert.equal((await call('POST', '/api/account/pay', {}, b)).body.url, 'https://rzp.io/x');
  const linkId = one<{ link_id: string }>('SELECT link_id FROM payments')!.link_id;
  const event = (paid: number) => JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: linkId, amount_paid: paid } } } });
  const hook = (body: string, secret = 'rzp-hook') => call('POST', '/api/webhooks/razorpay', body, '', { 'x-razorpay-signature': sign(body, secret) });

  assert.equal((await hook(event(499900), 'wrong')).status, 403);
  await hook(event(100));
  assert.equal(until(), start);
  await hook(event(499900));
  await hook(event(499900));
  assert.equal(until(), start + 30 * 86_400_000);

  run('UPDATE firms SET paid_until = ? WHERE slug = ?', new Date(Date.now() - 8 * 86_400_000).toISOString(), 'beta-legal');
  process.env.OPENROUTER_API_KEY = 'k';
  outbound = [];
  assert.equal((await call('POST', '/api/public/beta-legal/intake/form', { ...client, consentAi: true, coreIssue: 'Unpaid wages' })).status, 201);
  assert.equal(outbound.length, 0);
});

test('the demo desk is separate from real firms and cannot change settings', async () => {
  const { cookie, body } = await call('POST', '/api/auth/demo', {});
  assert.equal(body.session.firm.isDemo, true);
  const leads = (await call('GET', '/api/leads', undefined, cookie)).body;
  assert.ok(leads.length && leads.every((l: any) => l.id.startsWith('lead_demo')));
  assert.equal((await call('POST', '/api/config', { firmName: 'Defaced' }, cookie)).status, 403);
  process.env.DEMO_MODE = 'false';
  assert.equal((await call('POST', '/api/auth/demo', {})).status, 404);
  process.env.DEMO_MODE = 'true';
});

test('repeated wrong passwords are slowed down', async () => {
  const codes: number[] = [];
  for (let i = 0; i < 12; i += 1) codes.push((await call('POST', '/api/auth/login', { email: 'guess@x.in', password: 'x' })).status);
  assert.equal(codes.at(-1), 429);
});
