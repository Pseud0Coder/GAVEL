# GAVEL — Legal Intake Desk

An intake desk for law firms: a client-facing AI assistant that takes a matter down
properly, screened against the firm, and grounded in the firm's own documents.

Built with React + Express, **OpenRouter** (`deepseek/deepseek-v4-flash`) for conversation,
extraction and embeddings, and **LlamaParse** for document parsing.

## The three surfaces

| URL | Surface | Purpose |
| --- | --- | --- |
| `/` | Landing page | Sells the desk. Two doors: **Sign in** → `/desk`, **Run a client intake** → `/demo` |
| `/desk` | Advocate desk | The working app: intake queue, matter files, conflict screen, knowledge base, firm profile |
| `/demo` | Client-facing demo agency | A plain, standalone website that exercises all four intake channels |

All three share one server and one API. The landing and demo pages are static files
(`landing/index.html`, `demo-agency/index.html`); the desk is the Vite app.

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

## Intake channels and agents

A client can reach the desk four ways. All of them land on the same matter file.

| Channel | Path | Agents |
| --- | --- | --- |
| Website form | Client completes the enquiry form and picks how the firm should respond | `caseAnalysisAgent` → `outreachAgent` **or** direct `handoffAgent` |
| Hosted chat | Client chats on the agency site | `chatAgent` → `handoffAgent` |
| WhatsApp | Emulated WhatsApp thread on the same agent | `chatAgent` (WhatsApp register) → `handoffAgent` |
| SMS or call | Emulated SMS thread; voice intake is a demonstration line only | `chatAgent` (SMS register) → `handoffAgent` |

- **`caseAnalysisAgent`** reads the form, runs the conflict screen and KB retrieval, and returns matter type,
  urgency level and reason, priority (1-5), a client-safe summary and a recommended next action.
- **`outreachAgent`** opens the conversation on the client's chosen channel (call script, WhatsApp or SMS),
  in that channel's register, and may not promise fees, timelines or outcomes.
- **`chatAgent`** is one agent segregated by channel: web, WhatsApp and SMS differ in length and register only.
  Guardrails, extraction and conflict questions are identical everywhere.
- **`handoffAgent`** closes the intake, writes the advocate summary and the client closing message, and marks
  the file ready (or flagged as an advocate-callback request).

Channel registers are enforced in `server/prompts.ts`; without an OpenRouter key the same flows run on
deterministic simulation so every channel is demonstrable offline.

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
                    │  data/*.json   │              │  LlamaParse → chunks → BM25  │
                    │                │              │  + embeddings (hybrid)       │
                    └────────────────┘              └──────────────────────────────┘
```

### Knowledge base pipeline

```
PDF upload ─► LlamaParse            ─► markdown pages ─► section-aware chunker
             (files v1 → parse v2)                        (heading breadcrumbs,
                                                           overlap, sentence splits)
                                                                   │
                          retrieval ◄── hybrid index ◄─────────────┘
                          BM25 + cosine over voyage-4-lite embeddings,
                          per-document cap, [KB:n] citations returned with replies
```

PDF is supported today. The pipeline is format-agnostic: new document types plug into
`SUPPORTED_MIME` (server/routes/kb.ts) and the LlamaParse client.

## Quickstart

```bash
npm install
cp .env.example .env      # fill in the keys below
npm run dev               # http://localhost:3000
```

| Variable | Required | Notes |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | yes | All four agents, plus embeddings. Get one at openrouter.ai/keys |
| `OPENROUTER_MODEL` | no | Defaults to `deepseek/deepseek-v4-flash` (1M context, structured outputs) |
| `OPENROUTER_EXTRACTION_MODEL` | no | Side-calls for extraction; defaults to the main model |
| `KB_EMBEDDING_MODEL` | no | Defaults to `voyageai/voyage-4-lite`; set `off` for lexical-only retrieval |
| `LLAMA_CLOUD_API_KEY` | for KB | LlamaParse document parsing (cloud.llamaindex.ai) |
| `LLAMA_PARSE_TIER` | no | `cost_effective` (default) · `agentic` · `agentic_plus` |
| `DEMO_MODE` | for public URLs | Shared-workspace guardrails, see below |
| `DEMO_RESET_HOURS` | no | Visitor matters older than this are deleted (default 6) |
| `RATE_LIMIT_PER_10MIN` | no | AI requests per IP (default 60) |
| `DEMO_KB_LIMIT` | no | Documents a visitor may index before the oldest is dropped (default 5) |

### Sharing the demo URL

With `DEMO_MODE=true` (set in `.env` for the hosted demo):

- visitor matters are deleted after `DEMO_RESET_HOURS`, so customers never read each
  other's files (seeded matters `lead_demo_*` are kept for a populated first impression);
- AI endpoints are rate-limited per IP, which protects the OpenRouter key;
- the knowledge base is capped, which protects the LlamaParse credits;
- the desk shows a `DEMO` chip so nobody mistakes it for their own workspace.

Turn it off with `DEMO_MODE=false` when working locally.

Without keys the app boots in **simulation mode**: the console, matter files, conflict
screening, and parsing failure paths all work with deterministic local heuristics, so
the product can be demonstrated before any accounts exist.

### Client-facing demo (kept separate, made to be deleted)

`demo-agency/index.html` is a plain, unbranded agency website that exercises all four
intake channels. It is served at **`/demo`** from the same server and calls the same
`/api/intake/*` endpoints. It deliberately does not follow the desk's design language,
because it is a demo prop rather than part of the product.

```bash
npm run dev            # then open http://localhost:3000/demo
```

To remove it: delete `demo-agency/` and the single `app.use('/demo', ...)` line in
`server.ts`. Nothing else references it. The channel agents and endpoints stay, since
they are the real capability.

Production build:

```bash
npm run build && npm start
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/status` | Mode, models, integration health, KB counts |
| `GET/POST` | `/api/config` | Firm profile (name, practice areas, tone, fees, jurisdiction) |
| `GET/POST` | `/api/leads` | Matter files |
| `GET` | `/api/leads/:id/conflicts` | Conflict screen against clients + documents |
| `POST` | `/api/leads/:id/evaluate` | Advocate screening note (KB-grounded) |
| `POST` | `/api/chat` | Advocate-side simulator (same `chatAgent`) |
| `POST` | `/api/intake/form` | Client form → analysis → outreach or callback |
| `POST` | `/api/intake/start` | Open a client session on `web` / `whatsapp` / `sms` |
| `POST` | `/api/intake/:id/reply` | Client message → channel-segregated `chatAgent` → handoff when complete |
| `GET` | `/api/intake/:id` | Client-safe session state (no notes, no evaluation) |
| `GET/POST` | `/api/kb/documents` | List / upload (multipart `file`, `tier`) |
| `GET/DELETE` | `/api/kb/documents/:id` | Parse status, chunk previews / removal |
| `POST` | `/api/kb/search` | Hybrid retrieval test (`query`, `k`) |

## Layout

```
server.ts                  bootstrap: API, landing, /desk, /demo routing
landing/index.html         marketing page (static)
demo-agency/index.html     client-facing demo site: form, WhatsApp, SMS, web chat (removable)
server/
  config.ts  leads.ts      firm profile; matter store + conflict screening
  openrouter.ts            chat / structured JSON / embeddings client
  prompts.ts  simulate.ts  prompts and the no-key simulation fallback
  demo.ts                  public-demo guardrails: rate limit, data reset, KB cap
  store.ts                 JSON persistence under data/
  agents/
    chatAgent.ts           conversational intake, segregated by channel
    caseAnalysisAgent.ts   form triage: urgency, priority, client-safe summary
    outreachAgent.ts       opens the conversation on the chosen channel
    handoffAgent.ts        closes intake, prepares the advocate summary
  kb/llamaparse.ts         LlamaParse client (upload → job → poll → markdown)
  kb/chunker.ts            section-aware markdown chunker
  kb/retriever.ts          BM25 + cosine hybrid retrieval
  kb/index.ts              KB service: ingest, status, search, citations
  routes/                  intake, chat, leads, config, kb, status
src/
  components/              Rail, Pipeline, LiveCapture, MatterFile, Transcript,
                           KnowledgeBase, FirmSettings, ui primitives
  lib/                     api client, formatters
```

## Adding a firm (current deployment model)

Right now the deployment is single-tenant: one server, one firm profile, one knowledge
base, configured from `/desk → Firm profile`. Multi-tenant (many firms on one deploy)
needs a tenant id on every record and a login that resolves it, which is the next
structural step after the demo.

## Known limits (deliberate)

- **No auth yet.** Every endpoint is open; do not expose beyond localhost until a
  session layer lands.
- **JSON-file persistence.** Fine for a pilot; swap `server/store.ts` for SQLite/Postgres
  before firm-wide use. Uploaded PDFs are stored as parsed markdown under `data/kb/`.
- **No streaming.** Replies arrive whole; extraction and reply run in parallel.
- **Screening scope.** Adverse parties are checked against client names of record and
  indexed documents — not yet an external conflict database.

See `DESIGN.md` for the product and interface rationale.
