# Oscar Night AI

Three AI critics debate the 2026 Oscar nominees in real time. Each agent autonomously searches the web, challenges opposing arguments, and cites sources — then a fourth agent synthesizes the debate into win-probability odds.

---

## How it works

### Agentic workflow

```
START
  │
  ▼
┌─────────────────────────────────────────────────────┐
│  claudeAgent — "The Cinephile" (Claude Sonnet 4.6)  │
│  Focuses on: artistic merit, cinematography,         │
│  directorial vision, filmmaker pedigree              │
└──────────────────────────┬──────────────────────────┘
                           │ writes argument to state
                           ▼
┌─────────────────────────────────────────────────────┐
│  gptAgent — "The Contrarian" (GPT-4.1)              │
│  Focuses on: Academy voting history, guild blocs,   │
│  precursor results, box office, upsets              │
│  Reads: Claude's argument — can challenge it        │
└──────────────────────────┬──────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────┐
│  geminiAgent — "The Populist" (Gemini 2.5 Pro)      │
│  Focuses on: audience scores, social buzz,          │
│  awards momentum, cultural zeitgeist                │
│  Reads: Claude + GPT arguments — can challenge both │
└──────────────────────────┬──────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────┐
│  oddsmakerAgent — "The Oddsmaker" (GPT-4o-mini)     │
│  Reads all three arguments + confidence scores,     │
│  optionally checks prediction markets,              │
│  outputs normalized win probabilities               │
└──────────────────────────┬──────────────────────────┘
                           │
                          END
```

Each of the first three agents runs as a **LangGraph ReAct agent** — it decides autonomously how many tool calls to make before settling on a final argument. The agents share three tools:

| Tool | What it does |
|------|-------------|
| `web_search` | Calls Tavily Search, returns top 3 results with title, URL, snippet |
| `challenge_claim` | Appends "counter-evidence OR criticism" to a query, used to rebut prior arguments |
| `cite_source` | Records a URL + summary into a per-agent citations map |

The final state shape passed through the graph:

```ts
{
  nominees: string[],
  arguments: {
    claude:  { text, sources, score },
    gpt:     { text, sources, score },
    gemini:  { text, sources, score },
  },
  odds: Record<string, number>,   // nominee → win probability
  unverified_claims: string[],    // claims flagged by agents
  messages: BaseMessage[],
}
```

### UI

The frontend (`app/page.tsx`) connects to `POST /api/debate` and consumes a **Server-Sent Events (SSE)** stream. As events arrive, the UI updates in real time:

- Each agent card shows an animated waveform while active
- Tool calls appear inline as chips: `🔍 Searched: "…"` / `⚡ Challenged: "…"`
- Agent arguments stream in token by token with a fade-in
- The odds bar chart animates in when the Oddsmaker finishes
- ElevenLabs audio auto-plays when a `voice` event arrives

---

## Setup

### 1. Clone and install

```bash
git clone <repo>
cd oscar-night-ai
npm install
```

### 2. Configure API keys

Copy `.env.local` and fill in your keys:

```env
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
GOOGLE_API_KEY=AIza...
TAVILY_API_KEY=tvly-...
ELEVENLABS_API_KEY=...
```

- **Anthropic** — [console.anthropic.com](https://console.anthropic.com)
- **OpenAI** — [platform.openai.com](https://platform.openai.com)
- **Google AI** — [aistudio.google.com](https://aistudio.google.com) — billing must be enabled for `gemini-2.5-pro`
- **Tavily** — [app.tavily.com](https://app.tavily.com)
- **ElevenLabs** — [elevenlabs.io](https://elevenlabs.io) (optional — only needed for voice)

### 3. Run the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), pick a category, click **Start Debate**.

---

## Run from the command line

To run a debate and print results to the console without the UI:

```bash
# Best Picture (default)
npx tsx --env-file=.env.local scripts/runDebate.ts

# Any other category
CATEGORY="Directing" npx tsx --env-file=.env.local scripts/runDebate.ts
CATEGORY="Actor in a Leading Role" npx tsx --env-file=.env.local scripts/runDebate.ts
```

---

## Tests

```bash
npm test              # run all tests once
npm run test:watch    # watch mode
npm run test:ui       # browser UI
```

Tests use **Vitest** with mocked LLM clients — no API calls or keys required. Covers:

- `lib/tools.ts` — live integration tests against Tavily (requires `TAVILY_API_KEY`)
- `lib/debateGraph.ts` — unit tests for parsers, state reducers, and full graph flow with mocked agents

---

## Project structure

```
oscar-night-ai/
├── app/
│   ├── page.tsx          # debate UI (SSE client, 3-column layout)
│   └── api/debate/
│       └── route.ts      # SSE endpoint — runs the LangGraph debate
├── lib/
│   ├── debateGraph.ts    # LangGraph StateGraph — 4 agent nodes
│   └── tools.ts          # web_search, challenge_claim, cite_source
├── data/
│   └── nominees.ts       # 2026 Oscar nominees by category
├── scripts/
│   └── runDebate.ts      # CLI runner
└── __tests__/
    ├── tools.test.ts
    └── debateGraph.test.ts
```

---

## Adding nominees for future years

Edit `data/nominees.ts` and add a new entry to the `ceremonies` array:

```ts
{
  year: 2027,
  categories: {
    "Best Picture": ["Film A", "Film B", ...],
    // ...
  }
}
```

Then update `YEAR` in `scripts/runDebate.ts` and `listCategories(2026)` in `app/page.tsx`.
