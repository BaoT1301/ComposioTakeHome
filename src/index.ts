import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadToolsFromDocs } from "./parse.js";
import { fetchToolsFromAPI } from "./fetch.js";
import { findExplicitDependencies, findHeuristicDependencies, findLLMDependencies, mergeEdges } from "./analyze.js";
import { generateVisualization } from "./visualize.js";
import type { DependencyGraph, Tool } from "./types.js";

// ── Config ────────────────────────────────────────────────────────────────────
const COMPOSIO_API_KEY = process.env["COMPOSIO_API_KEY"] ?? "";
const OPENROUTER_API_KEY = process.env["OPENROUTER_API_KEY"] ?? "";
const GEMINI_API_KEY = process.env["GEMINI_API_KEY"] ?? "";
const GROQ_API_KEY = process.env["GROQ_API_KEY"] ?? "";
const CACHE_PATH = join(process.cwd(), "data", "tools_cache.json");
const GRAPH_PATH = join(process.cwd(), "graph.json");
const VIZ_PATH = join(process.cwd(), "visualization.html");

async function loadEnv() {
  try {
    const env = await readFile(join(process.cwd(), ".env"), "utf-8");
    for (const line of env.split("\n")) {
      const [key, ...rest] = line.split("=");
      if (key && rest.length && !process.env[key?.trim()]) {
        process.env[key.trim()] = rest.join("=").trim();
      }
    }
  } catch {
    // No .env file — that's fine
  }
}

async function getTools(): Promise<Tool[]> {
  // Try loading cached tools first
  try {
    const cached = JSON.parse(await readFile(CACHE_PATH, "utf-8")) as Tool[];
    console.log(`Loaded ${cached.length} tools from cache`);
    return cached;
  } catch {
    // Cache miss — fetch or parse
  }

  let tools: Tool[];

  if (COMPOSIO_API_KEY || process.env["COMPOSIO_API_KEY"]) {
    const key = COMPOSIO_API_KEY || process.env["COMPOSIO_API_KEY"]!;
    console.log("Fetching tools from Composio API...");
    try {
      tools = await fetchToolsFromAPI(key);
    } catch (err) {
      console.warn(`API fetch failed (${err}), falling back to docs parser`);
      tools = await loadToolsFromDocs();
    }
  } else {
    console.log("No COMPOSIO_API_KEY found — using pre-fetched docs");
    tools = await loadToolsFromDocs();
  }

  // Cache for future runs
  await writeFile(CACHE_PATH, JSON.stringify(tools, null, 2), "utf-8");
  console.log(`Cached ${tools.length} tools to ${CACHE_PATH}`);

  return tools;
}

async function main() {
  await loadEnv();

  console.log("\n╔══════════════════════════════════════════╗");
  console.log("║  Composio Tool Dependency Graph Builder  ║");
  console.log("╚══════════════════════════════════════════╝\n");

  // ── Step 1: Load tool schemas ──────────────────────────────────────────────
  console.log("Step 1: Loading tool schemas...");
  const tools = await getTools();
  const githubCount = tools.filter((t) => t.toolkit === "GITHUB").length;
  const googleCount = tools.filter((t) => t.toolkit === "GOOGLESUPER").length;
  console.log(`  GitHub tools: ${githubCount}`);
  console.log(`  Google Super tools: ${googleCount}`);
  console.log(`  Total: ${tools.length}\n`);

  // ── Step 2: Pass 1 — Explicit description references ──────────────────────
  console.log("Step 2: Pass 1 — Explicit description references...");
  const explicitEdges = findExplicitDependencies(tools);
  console.log(`  Found ${explicitEdges.length} explicit dependencies\n`);

  // ── Step 3: Pass 2 — Heuristic parameter-name matching ────────────────────
  console.log("Step 3: Pass 2 — Heuristic parameter-name matching...");
  const heuristicEdges = findHeuristicDependencies(tools);
  console.log(`  Found ${heuristicEdges.length} heuristic dependencies\n`);

  // ── Step 4: Pass 3 — LLM semantic analysis ────────────────────────────────
  let llmEdges = [] as typeof explicitEdges;
  const orKey = OPENROUTER_API_KEY || process.env["OPENROUTER_API_KEY"] || "";
  const gemKey = GEMINI_API_KEY || process.env["GEMINI_API_KEY"] || "";
  if (orKey || gemKey) {
    const provider = gemKey ? "Gemini" : "OpenRouter";
    console.log(`Step 4: Pass 3 — LLM semantic analysis (${provider})...`);
    const priorEdges = [...explicitEdges, ...heuristicEdges];
    llmEdges = await findLLMDependencies(tools, orKey, priorEdges, gemKey);
    console.log(`  Found ${llmEdges.length} additional LLM dependencies\n`);
  } else {
    console.log("Step 4: Skipping LLM pass (set OPENROUTER_API_KEY or GEMINI_API_KEY to enable)\n");
  }

  // ── Step 5: Merge and deduplicate ─────────────────────────────────────────
  console.log("Step 5: Merging and deduplicating edges...");
  const allEdges = mergeEdges(explicitEdges, heuristicEdges, llmEdges);
  console.log(`  Total unique edges: ${allEdges.length}\n`);

  // ── Step 6: Build final graph ──────────────────────────────────────────────
  const graph: DependencyGraph = {
    tools,
    edges: allEdges,
    metadata: {
      generatedAt: new Date().toISOString(),
      toolCounts: { GITHUB: githubCount, GOOGLESUPER: googleCount },
      edgeCounts: {
        explicit: explicitEdges.length,
        heuristic: heuristicEdges.length,
        llm: llmEdges.length,
      },
      totalTools: tools.length,
      totalEdges: allEdges.length,
    },
  };

  // ── Step 7: Save graph.json ────────────────────────────────────────────────
  console.log("Step 6: Saving graph.json...");
  await writeFile(GRAPH_PATH, JSON.stringify(graph, null, 2), "utf-8");
  console.log(`  Saved to ${GRAPH_PATH}\n`);

  // ── Step 8: Generate visualization ────────────────────────────────────────
  console.log("Step 7: Generating visualization...");
  const html = generateVisualization(graph);
  await writeFile(VIZ_PATH, html, "utf-8");
  console.log(`  Saved to ${VIZ_PATH}\n`);

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log("╔══════════════════════════════════════════╗");
  console.log("║                  DONE!                   ║");
  console.log("╠══════════════════════════════════════════╣");
  console.log(`║  Tools analyzed: ${String(tools.length).padEnd(24)}║`);
  console.log(`║  Dependency edges: ${String(allEdges.length).padEnd(22)}║`);
  console.log(`║    • Explicit:   ${String(explicitEdges.length).padEnd(24)}║`);
  console.log(`║    • Heuristic:  ${String(heuristicEdges.length).padEnd(24)}║`);
  console.log(`║    • LLM:        ${String(llmEdges.length).padEnd(24)}║`);
  console.log("╠══════════════════════════════════════════╣");
  console.log("║  Outputs:                                ║");
  console.log("║    graph.json                            ║");
  console.log("║    visualization.html                    ║");
  console.log("╚══════════════════════════════════════════╝\n");

  // Top most-depended-on tools (highest out-degree = most tools require them first)
  const outDegree = new Map<string, number>();
  for (const e of allEdges) outDegree.set(e.from, (outDegree.get(e.from) ?? 0) + 1);
  const topPrereqs = [...outDegree.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  console.log("Top 10 most-required prerequisite tools (call these first):");
  for (const [slug, count] of topPrereqs) {
    console.log(`  ${count.toString().padStart(3)} tools need → ${slug}`);
  }

  // Tools with most prerequisites (highest in-degree)
  const inDegree = new Map<string, number>();
  for (const e of allEdges) inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  const topDependents = [...inDegree.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  console.log("\nTop 5 tools with most prerequisites:");
  for (const [slug, count] of topDependents) {
    console.log(`  ${slug} ← needs ${count} prerequisite tools`);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
