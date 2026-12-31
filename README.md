# GAVEL — Legal Intake Desk

An intake desk for law firms: a client-facing AI assistant that takes a matter down
properly, screened against the firm, and grounded in the firm's own documents.

Built with React, Express and SQLite. **OpenRouter** (`deepseek/deepseek-v4-flash`) and **LlamaParse** are optional.

## Pages

| URL | Who it is for |
| --- | --- |
| `/` | Landing page |
| `/desk` | The firm. Sign-in required: enquiry queue, matter files, conflict screen, documents, account |
| `/f/<firm>` | That firm's clients: consent, enquiry form, website chat, WhatsApp link |
| `/demo` | The same client page for a made-up firm, only when `DEMO_MODE=true` |

One server holds many firms. Each firm's files, documents, team and settings are separate.

---

## The idea

Intake is a screening instrument, not a chatbot.

1. **Every fact becomes a sourced artifact.** Live capture builds an evidence record —
   name, contact, facts, adverse party, deadlines — and opens a matter file with a
   reference (`GVL-YYMM-XXXX`). Nothing enters the file until the client states it.
2. **The assistant may only say what the firm can stand behind.** A hard guardrail
   blocks legal advice, statutes from memory, and anything outside the firm profile or
   the knowledge base. Firm-policy statements carry `[KB:n]` citations.
3. **Conflict screening is real, not theatre.** Every adverse party is compared against
   existing clients of record and against the indexed firm documents before the file is
   accepted.

## Channels and agents

| Channel | Real firms | Demo firm |
| --- | --- | --- |
| Website form | Yes, an advocate calls back | Yes, plus acted-out assistant follow-ups |
| Website chat | Yes | Yes |
| WhatsApp | Yes, once the firm connects its number | Acted out on screen |
| SMS and calls | No | Acted out on screen |

- **`caseAnalysisAgent`** reads the form, runs the conflict screen and KB retrieval, and returns matter type,
  urgency level and reason, priority (1-5), a client-safe summary and a recommended next action.
- **`outreachAgent`** opens the conversation on the client's chosen channel (call script, WhatsApp or SMS),
  in that channel's register, and may not promise fees, timelines or outcomes.
- **`chatAgent`** is one agent segregated by channel: web, WhatsApp and SMS differ in length and register only.
  Guardrails, extraction and conflict questions are identical everywhere.
- **`handoffAgent`** closes the intake, writes the advocate summary and the client closing message, and marks
  the file ready (or flagged as an advocate-callback request).

Without AI (no key, the firm said no, or the client said no) the same steps run on fixed questions and rules on this server.

## Privacy

- On the website, clients tick a box before anything is kept, with a **separate, optional** choice about AI. The file records when, and which wording (`server/consent.ts`). On WhatsApp the first message is kept, and nothing goes to AI until the client replies YES.
- Each firm picks what outside AI may see: nothing, masked text (the default), or unmasked text.
- **Masking lowers what is shared; it does not make a story anonymous.** It catches names already on file or given in answer to a question, phones, emails, PAN, Aadhaar and account numbers. A person, place or employer mentioned in passing can get through.
- Conversations and files reach a model only through `server/ai.ts`. Document search also sends text out, for "unmasked" firms only. OpenRouter is told to use only providers that do not collect prompts.
- PDFs are read on this server. LlamaParse is optional and receives the whole document.
- Documents are desk-only unless marked for clients. Desk-only ones are never used in client chats, but excerpts can go to AI in screening notes.
- The consent wording is a draft. Have an advocate check it before real use.

## Architecture

```
                    ┌────────────────────────── browser ──────────────────────────┐
                    │  Intake queue │ Evidence record / matter file │ Channel log   │
                    └───────────────────────────────┬──────────────────────────────┘
                                                    │ /api
                    ┌───────────────────────────────▼──────────────────────────────┐
   OpenRouter ──────┤  chat route        intake reply + structured extraction      │
   deepseek/        │  leads routes      matter files, notes, status, screening    │
   deepseek-v4.1-   │  kb routes         upload, parse status, retrieval test      │
   flash            │  config/status     firm profile, integration health          │
                    └───────┬───────────────────────────────┬──────────────────────┘
                            │                               │
                    ┌───────▼────────┐              ┌───────▼──────────────────────┐
                    │  matter store  │              │  knowledge base              │
                    │  SQLite        │              │  PDF text → chunks → BM25    │
                    │                │              │  + embeddings (if unmasked)  │
                    └────────────────┘              └──────────────────────────────┘
```

## Quickstart

Needs Node 22.13 or newer.

```bash
npm install
cp .env.example .env      # every value is explained there, and all are optional
npm run dev               # http://localhost:3000
```

Set `SIGNUP_CODE` to open a firm at `/desk`, or `DEMO_MODE=true` to look around the made-up one.

```bash
npm test                  # needs no accounts; outside services are faked
npm run lint
npm run build && npm start
npm run reset-password -- owner@firm.in    # for an owner who is locked out
```

## Going live

1. **Host** with a disk that survives restarts and HTTPS in front. Free plans that wipe the disk will lose every file. Set `PUBLIC_URL`, `TRUST_PROXY`, `GAVEL_DB`, `APP_SECRET` and `SIGNUP_CODE`, and run `npm run build && npm start` with `NODE_ENV=production`.
2. **Back up** the database file daily, for example `sqlite3 gavel.db ".backup copy.db"`. It is not encrypted by Gavel, so use an encrypted disk.
3. **OpenRouter** (optional): set `OPENROUTER_API_KEY`, and a spending limit on the key.
4. **WhatsApp** (optional): create a Meta app with WhatsApp added. Set `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN`. Point its webhook at `https://<your address>/api/webhooks/whatsapp` and subscribe to `messages`. The firm then enters its phone number ID and permanent token under Account.
5. **Razorpay** (optional): set the two keys and `GAVEL_PRICE_INR`. Add a webhook to `https://<your address>/api/webhooks/razorpay` for `payment_link.paid`, and put its secret in `RAZORPAY_WEBHOOK_SECRET`. Payments are per period and do not renew by themselves.

## API

| Path | Access |
| --- | --- |
| `/api/auth/*` | Sign in, sign up with code, change password |
| `/api/public/<firm>/*` | Clients: page settings, form, chat, withdraw AI consent |
| `/api/leads`, `/api/kb`, `/api/chat`, `/api/status`, `GET /api/config` | Signed-in members of that firm |
| `/api/account/*`, `POST /api/config` | The firm's owner |
| `/api/webhooks/whatsapp`, `/api/webhooks/razorpay` | Signed by Meta and Razorpay |

## Layout

```
server.ts            pages and start-up
server/app.ts        the API and who may reach what
server/auth.ts       sessions, passwords, roles
server/db.ts         SQLite schema
server/firms.ts      firms, settings, plan state
server/ai.ts         the only route to a model: permission, then masking
server/redact.ts     masking and restoring
server/consent.ts    the wording clients agree to
server/intake.ts     one client message, any channel
server/whatsapp.ts   WhatsApp Cloud API
server/billing.ts    Razorpay payment links
server/simulate.ts   fixed questions and rules
server/agents/ kb/ routes/
client-intake/       the client-facing page
src/                 the desk
test/                API tests
```

## Known limits

- One server process: rate limits and message ordering live in memory, and SQLite is one file.
- No emails: new enquiries wait in the desk, and temporary passwords are passed on by the owner.
- WhatsApp handles text only, and advocates reply from their own phone, not from the desk.
- Conflict checks compare the other side with this firm's client names and indexed documents only.
- Data from the earlier JSON version (`data/*.json`) is not imported or deleted.

See `DESIGN.md` for the product and interface rationale.
