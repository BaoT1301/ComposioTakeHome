# Tool Dependency Graph — Composio Take-Home

> **Which Composio tools must you call *before* another tool?**
>
> This project answers that question for all **1,339 tools** across the GitHub and Google Super toolkits — using a 3-pass analysis pipeline (explicit references → heuristic matching → GPT-4o semantic reasoning) — and visualizes the resulting **1,589-edge dependency graph** as an interactive D3.js explorer.

---

## Live Demo

Open `visualization.html` in any browser — no server needed, fully self-contained.

---

## The Problem

When building an AI agent with Composio tools, calling a tool like `GMAIL_SEND_EMAIL` requires a `thread_id`. But where does that come from? You need to call `GMAIL_LIST_THREADS` first. These implicit **tool dependencies** are critical for agents to plan call sequences correctly — but they're buried in parameter descriptions with no explicit map.

This project extracts and maps all such dependencies automatically.

---

## Approach: 3-Pass Analysis Pipeline

### Pass 1 — Explicit References (6 edges)
Regex scan of every parameter description for direct tool slug mentions (`TOOL_NAME_HERE`). High confidence, low coverage.

### Pass 2 — Heuristic Parameter Matching (1,113 edges)
Pattern-based analysis identifying "derived" parameters:
- Parameters ending in `_id`, `_key`, `_token`, `_name`, `owner`, `repo`, `calendarId`, etc.
- Cross-referenced against a curated `KNOWN_PRODUCERS` map (toolkit-scoped to prevent false cross-service matches)
- Filters out trigger/webhook tools, prevents self-referential cycles via `toolRequiresParam` guard
- Prefers LIST/SEARCH tools over GET tools as producers

### Pass 3 — LLM Semantic Analysis via GPT-4o (472 edges)
Groups tools by domain, constructs focused prompts asking GPT-4o:
> *"Which of these tools must be called before another to obtain a required parameter?"*

LLM output is parsed and merged as additional edges with `source: "llm"`.

**Total: 1,589 unique dependency edges across 1,339 tools.**

---

## Results

| Metric | Value |
|--------|-------|
| Tools analyzed | 1,339 (854 GitHub + 485 Google Super) |
| Dependency edges | 1,589 |
| Explicit (regex) | 6 |
| Heuristic (pattern) | 1,113 |
| LLM (GPT-4o) | 472 |
| Avg prerequisites per tool | ~1.2 |

**Most-connected hub tools** (highest out-degree — most commonly required as prerequisites):
1. `GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER`
2. `GITHUB_LIST_ISSUES_FOR_A_REPOSITORY`
3. `GOOGLESUPER_LIST_CALENDARS`
4. `GOOGLESUPER_FILES_LIST`
5. `GMAIL_LIST_THREADS`

---

## Visualization Features

The interactive graph (`visualization.html`) includes:

- **Force-directed layout** with D3.js physics simulation
- **Color-coded by service** (19 categories across GitHub & Google)
- **Node size** proportional to connection count (hubs are visually dominant)
- **Animated edges** with marching-ant dashes when a node is selected, color-coded by source type (green = explicit, purple = heuristic, amber = LLM)
- **Click any node** → detail panel shows prerequisites + what it unlocks, clickable to jump
- **Filters**: toolkit toggle, edge source filter (explicit / heuristic / LLM), category legend pills
- **Hub mode** (`H`) — show only the top 15% most-connected tools
- **Live search** by tool name or slug
- **Animated stat counters** on load
- **Keyboard shortcuts**: `Esc` deselect · `L` labels · `H` hub nodes · `R` reset view

---

## Quickstart

```bash
# 1. Install dependencies
npm install

# 2. Set your API keys in .env
COMPOSIO_API_KEY=your_key_here   # from composio.dev dashboard
OPENAI_API_KEY=your_key_here     # for LLM pass (optional, falls back to heuristic)

# 3. Run the full pipeline
npm start

# 4. Open the result
open visualization.html   # or just double-click it
```

The pipeline caches tool schemas in `data/tools_cache.json` after the first run — subsequent runs skip the API fetch.

---

## Project Structure

```
dep-graph/
├── src/
│   ├── index.ts       # Main orchestrator
│   ├── types.ts       # TypeScript interfaces
│   ├── fetch.ts       # Composio API fetcher (with pagination)
│   ├── parse.ts       # Markdown doc parser (fallback)
│   ├── analyze.ts     # 3-pass dependency analysis engine
│   └── visualize.ts   # D3.js HTML generator
├── data/
│   └── tools_cache.json   # Cached tool schemas
├── graph.json             # Full dependency graph output
└── visualization.html     # Self-contained interactive explorer
```

---

## Output Format

`graph.json` follows this schema:

```ts
{
  tools: Tool[];           // All 1,339 tools with params
  edges: DependencyEdge[]; // All 1,589 dependency edges
  metadata: {
    generatedAt: string;
    totalTools: number;
    totalEdges: number;
    toolCounts: { GITHUB: number; GOOGLESUPER: number };
    edgeCounts: { explicit: number; heuristic: number; llm: number };
  }
}

// Each edge:
{
  from: string;       // Prerequisite tool slug
  to: string;         // Dependent tool slug
  parameter: string;  // The specific parameter that creates the dependency
  description: string;
  confidence: "high" | "medium" | "low";
  source: "explicit" | "heuristic" | "llm";
}
```

---

## Design Decisions

**Why 3 passes instead of just LLM?**
LLMs are expensive and slow at scale. With 1,339 tools, a naïve all-pairs LLM approach would require millions of tokens. Passes 1 and 2 handle ~70% of dependencies cheaply, letting Pass 3 focus LLM reasoning on genuinely ambiguous cases within domain groups.

**Why toolkit-scoped producers?**
Early versions matched `event_id` across GitHub and Google, creating false cross-toolkit edges. Scoping `KNOWN_PRODUCERS` to each toolkit eliminates this class of false positives entirely.

**Why exclude triggers/webhooks as producers?**
`*_TRIGGER` and `*_WATCH` tools emit events; they don't return IDs that other tools consume synchronously. Excluding them from the producer set cleaned up a significant source of noise.

---

*Built with Node.js, TypeScript, D3.js, and the Composio API.*
