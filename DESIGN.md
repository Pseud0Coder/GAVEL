# GAVEL — Design notes

Why the desk looks and behaves the way it does. Three decisions matter; everything else
follows from them.

---

## 1. Product model: intake as a screening instrument

Generic AI apps present a chat and hope. A firm cannot accept a matter on hope — intake
is a risk screen with legal consequences (conflicts, deadlines, privilege). So the
platform is organised around four artefacts, not around a conversation:

| Artefact | What it is | Where it lives |
| --- | --- | --- |
| **Evidence record** | Every intake field with a source and a state | Live capture (session view) |
| **Matter file** | Reference, parties, status, counsel notes, audit trail | Queue → matter view |
| **Conflict screen** | Adverse party vs. clients of record + indexed documents | Matter view, run on open |
| **Screening note** | Advocate-only assessment, grounded in firm documents | Matter view, on demand |

The conversation is one input surface for these artefacts — not the product.

**Consequences baked into the build**
- The assistant's guardrail is a first-class UI element (shows in every session), not a
  hidden prompt: no advice, no law from memory, no promises beyond the firm profile.
- Extraction runs on every turn, so the file is always current; a matter is opened as
  soon as one real field exists.
- Conflict screening happens before assessment, and its result is injected into the
  screening note — the model comments on the screen, it does not perform it.
- Citations (`[KB:n]`) are returned with replies and rendered as retrievable chips.

## 2. The knowledge base is the firm's voice

A general model cannot say what *this firm* charges, promises, or checks. The KB closes
that gap and is deliberately load-bearing:

- Documents are parsed with **LlamaParse** into structured markdown (headings preserved),
  because heading context is what makes legal chunks retrievable.
- Chunks are section-aware: a chunk never carries a false breadcrumb, oversized sections
  split on sentence boundaries, and a short overlap protects clauses that span a split.
- Retrieval is **hybrid**: BM25 (exact terms — section numbers, party names, statute
  nicknames) plus embeddings (`voyageai/voyage-4-lite`) for paraphrase. Per-document caps
  stop one long manual from monopolising context.
- Retrieval feeds both the live conversation and the screening note; if nothing matches,
  the assistant is instructed to defer to an advocate rather than improvise.
- The UI exposes the layer honestly: parse stage, chunk previews, and a retrieval test
  with score breakdowns, so an operator can verify what the model sees.

## 3. Interface language: chambers, ink first

A firm should recognise its own standards in the tool. The desk is built from ink, paper
and brass: a dark working canvas, one warm accent, and hairlines doing all the separating.

**Palette** (tokens in `src/index.css`, one accent, semantic colours only)

| Token | Ink (default) | Paper (light) | Use |
| --- | --- | --- | --- |
| `paper` | `#0d0f11` | `#f1efe9` | Workspace ground |
| `surface` | `#15181c` | `#fbfaf7` | Panels, cards |
| `line` | `#23272d` | `#d8d4c9` | Hairlines, the primary separator |
| `ink` | `#ece9e2` | `#15171a` | Text |
| `brass` | `#c89b56` | `#92672a` | The single accent: selection, action, citation |
| `danger` / `warn` / `ok` / `info` | lifted | muted, warm | Party, deadline, clearance, classification |

**Type**
- `Inter Tight` at 300, tight tracking: matter names, panel titles, page headlines. Light
  display weight is what makes the desk read as an instrument rather than a dashboard.
- `Inter` at 400: body and controls. Neutral and dense at small sizes.
- `JetBrains Mono`: references, timestamps, labels, scores. The "instrument" voice.

**Components with meaning**
- **Seal**: a ringed dot, not a pill. Status is read at a glance and never decorated.
- **Section labels**: numbered, letterspaced, ruled (`04 · SCREENING NOTE`).
- **Evidence receipts**: captured field, mono label, source line. Filled versus awaited
  reads as solid versus dashed, so the record's gaps are visible.
- **Coverage meter**: five ticks matching the five intake checkpoints.
- **Channel record**: one transcript, three renderings (web, WhatsApp, voice).
- **Surfaces**: pill controls for state and action, soft radii on cards, no heavy shadows.
  The workspace sits on a faint atmosphere with a grain overlay at 4%, never a flat fill.
- **Hard cuts**: sections separate by hairline and tone change. Nothing blends.

The marketing site (`marketing-site/index.html`) carries the same language at a louder
volume: ink canvas, drifting interface fragments, a scroll-driven capability switcher, and
one warm accent. The desk is the quiet version of the same instrument.

**Interaction rules**
- Accent appears only where action or sourcing exists. Nothing glows idly.
- No shadows beyond a soft panel lift; depth comes from hairlines and surface steps.
- Dark mode is a full token swap, not a filter.
- Empty states say what to do next in one sentence ("The queue is clear.").

---

## Model configuration

- **Main model: `deepseek/deepseek-v4-flash`** via OpenRouter — 1M-token context,
  structured-output support (used for extraction and triage), conversational range that
  survives the no-advice guardrail, and pricing that makes per-turn extraction viable
  (~$0.09/M in, $0.17/M out). One model serves all four agents. Overridable with
  `OPENROUTER_MODEL`.
- **Structured extraction** uses strict `json_schema` responses with a two-step
  degradation (`json_object`, then brace extraction) so a provider hiccup never breaks
  intake.
- **Reasoning effort** is set low on conversational turns (latency) and high on form
  triage and screening notes (judgement).
- **Embeddings** (`voyageai/voyage-4-lite`) are optional and degrade to BM25-only. A live
  retrieval test on a firm policy document scored the best section 1.00 (lexical 6.4,
  semantic 0.73) and surfaced the second section on meaning alone (lexical 0.0).
- **Demo guardrails** live in `server/demo.ts`: per-IP rate limiting, a visitor-data
  reset window, and a knowledge-base cap, so a public URL cannot burn the API budget or
  leak one visitor's matters into another's session.

## Roadmap discipline

Ordered by what a pilot would force, not by ambition: session auth → SQLite persistence →
more parse formats (DOCX, scanned notices) → reply streaming → external conflict
databases → per-firm multi-tenancy.
