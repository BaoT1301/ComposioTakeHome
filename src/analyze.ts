import type { Tool, DependencyEdge, DependencyConfidence } from "./types.js";

// ─── Pass 1: Explicit description references ──────────────────────────────────
// Parameter descriptions often literally name which tool provides the value.
// e.g. "Use GITHUB_LIST_REPOSITORY_ISSUES to get this number"

const SLUG_PATTERN = /\b(GITHUB|GOOGLESUPER)_[A-Z][A-Z0-9_]+/g;

// Phrases that indicate a parameter value must come from another tool call
const DEPENDENCY_PHRASES = [
  /\buse\s+(\w+)\s+to\s+(get|find|fetch|retrieve|list)\b/i,
  /\breturned\s+(by|when|from)\b/i,
  /\bget\s+this\s+(id|value|by)\b/i,
  /\blist\s+\w+\s+to\s+get\b/i,
  /\b(list|get|fetch|retrieve)\s+.{0,40}\s+(first|action|method|endpoint)\b/i,
  /\bcall\s+the\s+\w+\b/i,
  /\bby\s+(calling|listing|fetching|using)\b/i,
  /\bfrom\s+(the\s+)?(list|get)\b/i,
];

function looksLikeDerivedParam(description: string): boolean {
  return DEPENDENCY_PHRASES.some((p) => p.test(description));
}

function extractExplicitSlugs(description: string, allSlugs: Set<string>): string[] {
  const found: string[] = [];
  for (const match of description.matchAll(SLUG_PATTERN)) {
    if (allSlugs.has(match[0])) found.push(match[0]);
  }
  return found;
}

export function findExplicitDependencies(tools: Tool[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];
  const allSlugs = new Set(tools.map((t) => t.slug));

  for (const tool of tools) {
    for (const param of tool.params) {
      if (!param.required) continue;

      const slugs = extractExplicitSlugs(param.description, allSlugs);
      for (const from of slugs) {
        if (from !== tool.slug) {
          edges.push({
            from,
            to: tool.slug,
            parameter: param.name,
            description: `'${param.name}' description explicitly references ${from}`,
            confidence: "high",
            source: "explicit",
          });
        }
      }
    }
  }

  return dedup(edges);
}

// ─── Pass 2: Heuristic parameter-name matching ────────────────────────────────
// Match parameter names to producer tools by resource keyword extraction.
// e.g. "issue_number" → resource "issue" → GITHUB_LIST_REPOSITORY_ISSUES

// Parameters that are almost certainly user-provided (not from another tool)
const USER_PROVIDED_PARAMS = new Set([
  "title", "body", "message", "content", "name", "description",
  "subject", "text", "label", "value", "query", "search", "email",
  "username", "login", "password", "url", "path", "color", "note",
  "summary", "comment_body", "assignees", "labels", "tags", "reason",
  "type", "status", "role", "permission", "scope", "limit", "page",
  "per_page", "sort", "direction", "order", "since", "until", "before",
  "after", "format", "media_type", "accept", "visibility",
]);

// Suffixes that strongly suggest a derived ID (snake_case and camelCase)
const DERIVED_SUFFIXES = [
  "_id", "_number", "_sha", "_ref", "_key", "_token",
  "_gid", "_oid", "_node_id",
  "Id", "Number", "Sha", "Ref",  // camelCase variants
];

// Standalone params that imply a preceding list call
const DERIVED_STANDALONE = new Set([
  // GitHub
  "owner", "repo", "thread_id", "message_id",
  "issue_number", "pull_number", "release_id", "artifact_id",
  "workflow_id", "run_id", "job_id", "migration_id", "invitation_id",
  "deployment_id", "environment_name", "hook_id", "key_id",
  "label_id", "milestone_number", "project_id", "column_id",
  "card_id", "team_id", "org", "organization", "installation_id",
  "check_run_id", "check_suite_id", "rule_id", "acl_id",
  "permission_id", "revision", "comment_id", "review_id",
  "gist_id", "blob_sha", "tree_sha", "commit_sha",
  // Google Super (snake_case)
  "calendar_id", "event_id", "file_id", "folder_id", "drive_id",
  "spreadsheet_id", "sheet_id", "contact_id", "group_id", "document_id",
  "revision_id", "tasklist_id", "task_id", "album_id",
  "conference_record_id", "participant_id", "transcript_id",
  "comment_id_google", "permission_id_google",
  // Google Super (camelCase — many APIs use this style)
  "calendarId", "eventId", "fileId", "folderId", "driveId",
  "spreadsheetId", "sheetId", "contactId", "groupId", "documentId",
  "revisionId", "tasklistId", "taskId", "albumId",
  "conferenceRecordId", "participantId",
  "messageId", "threadId", "draftId",
]);

function isDerivedParam(paramName: string, description: string): boolean {
  if (USER_PROVIDED_PARAMS.has(paramName)) return false;
  if (DERIVED_STANDALONE.has(paramName)) return true;
  if (DERIVED_SUFFIXES.some((s) => paramName.endsWith(s))) return true;
  if (looksLikeDerivedParam(description)) return true;
  return false;
}

/**
 * Extract the core resource keyword from a parameter name.
 * "issue_number" → "issue"
 * "pull_number" → "pull"
 * "calendar_id" → "calendar"
 * "thread_id" → "thread" → "gmail_thread" → check both
 */
function resourceKeywords(paramName: string): string[] {
  let name = paramName.toLowerCase();

  // Strip common suffixes
  for (const s of ["_id", "_number", "_sha", "_ref", "_key", "_gid", "_oid", "_node_id"]) {
    if (name.endsWith(s)) {
      name = name.slice(0, -s.length);
      break;
    }
  }

  // Split by underscore and return all meaningful parts
  const parts = name.split("_").filter((p) => p.length > 2);
  const results = [name, ...parts];

  // Expand some common abbreviations
  const expansions: Record<string, string[]> = {
    pr: ["pull", "pull_request"],
    sha: ["commit"],
    ref: ["branch", "tag", "commit"],
    pull: ["pull_request"],
    thread: ["thread", "gmail"],
    msg: ["message"],
    cal: ["calendar"],
    evt: ["event"],
    doc: ["document"],
    sheet: ["spreadsheet", "sheet"],
  };

  for (const part of parts) {
    if (expansions[part]) results.push(...expansions[part]);
  }

  return [...new Set(results)];
}

/**
 * Find tools that "produce" a resource — they list or search for it.
 * Prefer LIST/SEARCH tools (higher confidence) over GET tools.
 */
function findProducerTools(
  tools: Tool[],
  toolkit: "GITHUB" | "GOOGLESUPER",
  keywords: string[]
): Tool[] {
  // Strong producers return collections (likely contain ID arrays)
  const STRONG_VERBS = ["LIST", "SEARCH", "FIND", "QUERY"];
  // Weak producers are single-resource fetchers (also produce IDs but less broadly useful)
  const WEAK_VERBS = ["GET", "FETCH"];

  const strong: Tool[] = [];
  const weak: Tool[] = [];

  for (const t of tools) {
    if (t.toolkit !== toolkit) continue;
    const slug = t.slug.toUpperCase();
    // Exclude triggers, webhooks, and watch tools — they don't produce queryable data
    if (slug.endsWith("_TRIGGER") || slug.endsWith("_WATCH") || slug.includes("_WEBHOOK_")) continue;
    if (t.description.startsWith("Type: poll") || t.description.startsWith("Type: webhook")) continue;

    const matchesKw = keywords.some((kw) => slug.includes(kw.toUpperCase()));
    if (!matchesKw) continue;

    const isStrong = STRONG_VERBS.some((v) => slug.includes("_" + v + "_") || slug.endsWith("_" + v));
    const isWeak = WEAK_VERBS.some((v) => slug.includes("_" + v + "_") || slug.endsWith("_" + v));
    if (isStrong) strong.push(t);
    else if (isWeak) weak.push(t);
  }

  // Prefer strong producers; only include weak if no strong ones exist
  return strong.length > 0 ? strong.slice(0, 2) : weak.slice(0, 2);
}

// Toolkit-specific known producers. Prevents cross-toolkit false edges.
// Keyed by toolkit → param name (supports both snake_case and camelCase variants).
const KNOWN_PRODUCERS: Record<string, Record<string, string[]>> = {
  GITHUB: {
    // ── Repo-level ────────────────────────────────────────────────────────
    owner:             ["GITHUB_LIST_REPOSITORIES_FOR_AUTHENTICATED_USER"],
    repo:              ["GITHUB_LIST_REPOSITORIES_FOR_AUTHENTICATED_USER", "GITHUB_LIST_ORGANIZATION_REPOSITORIES"],
    org:               ["GITHUB_LIST_ORGANIZATIONS_FOR_AUTHENTICATED_USER"],
    // ── Issues / PRs ──────────────────────────────────────────────────────
    issue_number:      ["GITHUB_LIST_REPOSITORY_ISSUES"],
    pull_number:       ["GITHUB_LIST_PULL_REQUESTS"],
    comment_id:        ["GITHUB_LIST_ISSUE_COMMENTS", "GITHUB_LIST_REVIEW_COMMENTS_IN_A_REPOSITORY"],
    review_id:         ["GITHUB_LIST_REVIEWS_FOR_A_PULL_REQUEST"],
    milestone_number:  ["GITHUB_LIST_MILESTONES"],
    // ── Code / Git ────────────────────────────────────────────────────────
    branch:            ["GITHUB_LIST_BRANCHES"],
    commit_sha:        ["GITHUB_LIST_COMMITS"],
    blob_sha:          ["GITHUB_GET_A_TREE"],
    tree_sha:          ["GITHUB_GET_A_TREE"],
    tag_name:          ["GITHUB_LIST_TAGS"],
    // ── CI / Actions ──────────────────────────────────────────────────────
    workflow_id:       ["GITHUB_LIST_REPOSITORY_WORKFLOWS"],
    run_id:            ["GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY"],
    artifact_id:       ["GITHUB_LIST_ARTIFACTS_FOR_A_REPOSITORY", "GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS"],
    job_id:            ["GITHUB_LIST_JOBS_FOR_A_WORKFLOW_RUN"],
    check_run_id:      ["GITHUB_LIST_CHECK_RUNS_FOR_A_GIT_REFERENCE"],
    check_suite_id:    ["GITHUB_LIST_CHECK_SUITES_FOR_A_GIT_REFERENCE"],
    // ── Releases ──────────────────────────────────────────────────────────
    release_id:        ["GITHUB_LIST_RELEASES"],
    asset_id:          ["GITHUB_LIST_RELEASE_ASSETS"],
    // ── Deployments / Environments ────────────────────────────────────────
    deployment_id:     ["GITHUB_LIST_DEPLOYMENTS"],
    environment_name:  ["GITHUB_LIST_ENVIRONMENTS"],
    // ── Teams / Org admin ─────────────────────────────────────────────────
    team_id:           ["GITHUB_LIST_TEAMS"],
    team_slug:         ["GITHUB_LIST_TEAMS"],
    label_id:          ["GITHUB_LIST_LABELS_FOR_A_REPOSITORY"],
    // ── Projects ──────────────────────────────────────────────────────────
    project_id:        ["GITHUB_LIST_USER_PROJECTS"],
    column_id:         ["GITHUB_LIST_PROJECT_COLUMNS"],
    card_id:           ["GITHUB_LIST_PROJECT_CARDS"],
    // ── Misc ──────────────────────────────────────────────────────────────
    gist_id:           ["GITHUB_LIST_GISTS_FOR_AUTHENTICATED_USER"],
    migration_id:      ["GITHUB_LIST_USER_MIGRATIONS"],
    hook_id:           ["GITHUB_LIST_REPOSITORY_WEBHOOKS"],
    key_id:            ["GITHUB_LIST_DEPLOY_KEYS"],
    installation_id:   ["GITHUB_LIST_APP_INSTALLATIONS_FOR_AUTHENTICATED_USER"],
    invitation_id:     ["GITHUB_LIST_REPOSITORY_INVITATIONS"],
  },
  GOOGLESUPER: {
    // ── Gmail ─────────────────────────────────────────────────────────────
    thread_id:         ["GOOGLESUPER_LIST_THREADS"],
    threadId:          ["GOOGLESUPER_LIST_THREADS"],
    message_id:        ["GOOGLESUPER_LIST_MESSAGES"],
    messageId:         ["GOOGLESUPER_LIST_MESSAGES"],
    draft_id:          ["GOOGLESUPER_LIST_DRAFTS"],
    draftId:           ["GOOGLESUPER_LIST_DRAFTS"],
    label_id:          ["GOOGLESUPER_LIST_LABELS"],
    labelId:           ["GOOGLESUPER_LIST_LABELS"],
    // ── Calendar ──────────────────────────────────────────────────────────
    calendar_id:       ["GOOGLESUPER_LIST_CALENDARS"],
    calendarId:        ["GOOGLESUPER_LIST_CALENDARS"],
    event_id:          ["GOOGLESUPER_EVENTS_LIST"],
    eventId:           ["GOOGLESUPER_EVENTS_LIST"],
    rule_id:           ["GOOGLESUPER_ACL_LIST"],
    // ── Drive ─────────────────────────────────────────────────────────────
    file_id:           ["GOOGLESUPER_LIST_FILES"],
    fileId:            ["GOOGLESUPER_LIST_FILES"],
    folder_id:         ["GOOGLESUPER_LIST_FILES"],
    folderId:          ["GOOGLESUPER_LIST_FILES"],
    drive_id:          ["GOOGLESUPER_LIST_SHARED_DRIVES", "GOOGLESUPER_LIST_TEAM_DRIVES"],
    driveId:           ["GOOGLESUPER_LIST_SHARED_DRIVES", "GOOGLESUPER_LIST_TEAM_DRIVES"],
    permission_id:     ["GOOGLESUPER_LIST_PERMISSIONS"],
    permissionId:      ["GOOGLESUPER_LIST_PERMISSIONS"],
    revision_id:       ["GOOGLESUPER_LIST_REVISIONS"],
    revisionId:        ["GOOGLESUPER_LIST_REVISIONS"],
    // ── Sheets ────────────────────────────────────────────────────────────
    spreadsheet_id:    ["GOOGLESUPER_GET_SPREADSHEET_INFO"],
    spreadsheetId:     ["GOOGLESUPER_GET_SPREADSHEET_INFO"],
    // ── Tasks ─────────────────────────────────────────────────────────────
    tasklist_id:       ["GOOGLESUPER_LIST_TASK_LISTS"],
    tasklistId:        ["GOOGLESUPER_LIST_TASK_LISTS"],
    // ── Meet ──────────────────────────────────────────────────────────────
    conference_record_id: ["GOOGLESUPER_LIST_CONFERENCE_RECORDS"],
    participant_id:    ["GOOGLESUPER_LIST_PARTICIPANTS"],
    // ── Photos / Albums ───────────────────────────────────────────────────
    album_id:          ["GOOGLESUPER_LIST_ALBUMS", "GOOGLESUPER_LIST_SHARED_ALBUMS"],
    albumId:           ["GOOGLESUPER_LIST_ALBUMS", "GOOGLESUPER_LIST_SHARED_ALBUMS"],
  },
};

export function findHeuristicDependencies(tools: Tool[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];
  const slugToTool = new Map(tools.map((t) => [t.slug, t]));

  // A tool cannot be a producer of a parameter it also requires (would be circular)
  const toolRequiresParam = (slug: string, paramName: string): boolean => {
    const t = slugToTool.get(slug);
    return t?.params.some((p) => p.required && (p.name === paramName || p.name === paramName)) ?? false;
  };

  for (const tool of tools) {
    for (const param of tool.params) {
      if (!param.required) continue;
      if (!isDerivedParam(param.name, param.description)) continue;

      // Check toolkit-specific known producers first
      const toolkitProducers = KNOWN_PRODUCERS[tool.toolkit] ?? {};
      const knownProducerSlugs = toolkitProducers[param.name] ?? [];
      for (const fromSlug of knownProducerSlugs) {
        if (slugToTool.has(fromSlug) && fromSlug !== tool.slug && !toolRequiresParam(fromSlug, param.name)) {
          edges.push({
            from: fromSlug,
            to: tool.slug,
            parameter: param.name,
            description: `'${param.name}' is a resource ID typically obtained from ${fromSlug}`,
            confidence: "high",
            source: "heuristic",
          });
        }
      }

      if (knownProducerSlugs.length > 0) continue;

      // Dynamic matching: find producer tools by resource keyword
      const keywords = resourceKeywords(param.name);
      const producers = findProducerTools(tools, tool.toolkit, keywords);

      for (const producer of producers.slice(0, 3)) { // cap at 3 producers per param
        if (producer.slug !== tool.slug && !toolRequiresParam(producer.slug, param.name)) {
          edges.push({
            from: producer.slug,
            to: tool.slug,
            parameter: param.name,
            description: `'${param.name}' can be obtained from ${producer.slug} (keyword: ${keywords[0]})`,
            confidence: "medium",
            source: "heuristic",
          });
        }
      }
    }
  }

  return dedup(edges);
}

// ─── Pass 3: LLM-based semantic analysis ─────────────────────────────────────
// Group tools by resource domain and ask an LLM to find remaining dependencies.

interface LLMEdge {
  from: string;
  to: string;
  parameter: string;
  description: string;
}

async function callOpenRouter(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model = "google/gemini-flash-1.5"
): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });

  if (!res.ok) throw new Error(`OpenRouter error: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { choices: Array<{ message: { content: string } }> };
  return data.choices[0]?.message?.content ?? "{}";
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string
): Promise<string> {
  const model = "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) throw new Error(`Gemini error: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as {
    candidates: Array<{ content: { parts: Array<{ text: string }> } }>;
  };
  return data.candidates[0]?.content?.parts[0]?.text ?? "{}";
}

async function callGroq(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string
): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });

  if (!res.ok) throw new Error(`Groq error: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { choices: Array<{ message: { content: string } }> };
  return data.choices[0]?.message?.content ?? "{}";
}

async function callOpenAI(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string
): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });

  if (!res.ok) throw new Error(`OpenAI error: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { choices: Array<{ message: { content: string } }> };
  return data.choices[0]?.message?.content ?? "{}";
}

type LLMProvider = "openrouter" | "gemini" | "groq" | "openai";

async function callLLM(systemPrompt: string, userPrompt: string, apiKey: string, provider: LLMProvider): Promise<string> {
  if (provider === "gemini") return callGemini(systemPrompt, userPrompt, apiKey);
  if (provider === "groq") return callGroq(systemPrompt, userPrompt, apiKey);
  if (provider === "openai") return callOpenAI(systemPrompt, userPrompt, apiKey);
  return callOpenRouter(systemPrompt, userPrompt, apiKey);
}

const SYSTEM_PROMPT = `You are an expert analyzing API tool schemas to find dependency relationships for agentic AI systems.

A DEPENDENCY exists when:
- Tool B requires a parameter (an ID, number, or resource identifier) that can ONLY be obtained by first calling Tool A
- The parameter is NOT something a user would naturally type themselves

You SHOULD NOT add dependencies when:
- The parameter is user-provided context (body, title, message, name, description, email address they know)
- The parameter has default values like "primary" or "me"
- It's a simple human-readable identifier the user knows

Return ONLY a valid JSON object: { "edges": [ { "from": "PRODUCER_SLUG", "to": "CONSUMER_SLUG", "parameter": "param_name", "description": "one line reason" } ] }`;

function buildGroupPrompt(groupTools: Tool[], allTools: Tool[]): string {
  // Only include same-toolkit producers to keep prompt small
  const toolkit = groupTools[0]?.toolkit ?? "GITHUB";
  const producers = allTools
    .filter((t) => {
      if (t.toolkit !== toolkit) return false;
      const s = t.slug.toUpperCase();
      return s.includes("_LIST") || s.includes("_SEARCH") || s.endsWith("_GET");
    })
    .map((t) => `${t.slug}: ${t.description.slice(0, 60)}`)
    .join("\n");

  const toolSummaries = groupTools.map((t) => {
    const requiredParams = t.params
      .filter((p) => p.required)
      .map((p) => `  ${p.name}: ${p.description.slice(0, 80)}`)
      .join("\n");
    return `${t.slug}\n${requiredParams || "  (no required params)"}`;
  });

  return `Producer tools available:\n${producers}\n\n---\nFind dependencies for:\n\n${toolSummaries.join("\n\n")}`;
}

function groupToolsByDomain(tools: Tool[]): Map<string, Tool[]> {
  const groups = new Map<string, Tool[]>();

  const domainKeywords: Array<[string, RegExp]> = [
    ["github-repos", /GITHUB_(LIST|GET|CREATE|DELETE|UPDATE)_(REPO|REPOS|REPOSITOR)/i],
    ["github-issues", /GITHUB_.+(ISSUE|MILESTONE|ASSIGNEE|LABEL)/i],
    ["github-pulls", /GITHUB_.+(PULL|REVIEW|CHECK)/i],
    ["github-code", /GITHUB_.+(COMMIT|BRANCH|TAG|BLOB|TREE|CONTENT|FILE|GIT_)/i],
    ["github-actions", /GITHUB_.+(WORKFLOW|RUN|JOB|ARTIFACT|RUNNER)/i],
    ["github-releases", /GITHUB_.+(RELEASE|ASSET)/i],
    ["github-projects", /GITHUB_.+(PROJECT|COLUMN|CARD|BOARD)/i],
    ["github-orgs", /GITHUB_.+(ORG|TEAM|MEMBER)/i],
    ["github-users", /GITHUB_.+(USER|FOLLOWER|FOLLOWING|EMAIL|KEY|TOKEN)/i],
    ["github-webhooks", /GITHUB_.+(HOOK|WEBHOOK|DEPLOYMENT|INVITATION)/i],
    ["github-security", /GITHUB_.+(VULN|ALERT|SECRET|SCAN|SECURITY|DEPENDABOT)/i],
    ["google-gmail", /GOOGLESUPER_GMAIL/i],
    ["google-calendar", /GOOGLESUPER_(CALENDAR|EVENTS|ACL|CALENDARLIST)/i],
    ["google-drive", /GOOGLESUPER_(FILES|DRIVES|PERMISSION|REVISION|ABOUT)/i],
    ["google-sheets", /GOOGLESUPER_(SPREADSHEET|SHEETS|VALUES|PIVOT|CHART)/i],
    ["google-contacts", /GOOGLESUPER_(PEOPLE|CONTACT|PERSON|OTHERCONTACT)/i],
    ["google-docs", /GOOGLESUPER_(DOCUMENT|DOC)/i],
    ["google-analytics", /GOOGLESUPER_(ANALYTICS|REPORT|RUN_REPORT|BATCH)/i],
    ["google-admin", /GOOGLESUPER_(GROUP|ORG|ADMIN|MEMBER|CUSTOMER)/i],
  ];

  for (const tool of tools) {
    let placed = false;
    for (const [domain, pattern] of domainKeywords) {
      if (pattern.test(tool.slug)) {
        if (!groups.has(domain)) groups.set(domain, []);
        groups.get(domain)!.push(tool);
        placed = true;
        break;
      }
    }
    if (!placed) {
      if (!groups.has("other")) groups.set("other", []);
      groups.get("other")!.push(tool);
    }
  }

  return groups;
}

export async function findLLMDependencies(
  tools: Tool[],
  openRouterKey: string,
  existingEdges: DependencyEdge[],
  geminiKey = "",
  groqKey = ""
): Promise<DependencyEdge[]> {
  const openAIKey = process.env["OPENAI_API_KEY"] ?? "";
  const provider: LLMProvider = openAIKey ? "openai" : groqKey ? "groq" : geminiKey ? "gemini" : "openrouter";
  const activeKey = openAIKey || groqKey || geminiKey || openRouterKey;
  console.log(`  Using provider: ${provider}`);
  const existingPairs = new Set(existingEdges.map((e) => `${e.from}→${e.to}→${e.parameter}`));
  const slugSet = new Set(tools.map((t) => t.slug));
  const edges: DependencyEdge[] = [];
  const groups = groupToolsByDomain(tools);

  console.log(`Running LLM analysis over ${groups.size} domain groups...`);

  for (const [domain, groupTools] of groups) {
    // Only analyze tools that have required params needing resolution
    const needsAnalysis = groupTools.filter((t) =>
      t.params.some((p) => p.required && isDerivedParam(p.name, p.description))
    );

    if (needsAnalysis.length === 0) continue;

    // Batch into chunks of 20 to keep prompts manageable
    const chunks: Tool[][] = [];
    for (let i = 0; i < needsAnalysis.length; i += 20) {
      chunks.push(needsAnalysis.slice(i, i + 20));
    }

      for (const chunk of chunks) {
      try {
        // Rate limit: 15 RPM free tier = 4s between calls
        await new Promise((r) => setTimeout(r, 4000));
        const prompt = buildGroupPrompt(chunk, tools);
        const raw = await callLLM(SYSTEM_PROMPT, prompt, activeKey, provider);
        const parsed = JSON.parse(raw) as { edges?: LLMEdge[] };

        for (const edge of parsed.edges ?? []) {
          if (!slugSet.has(edge.from) || !slugSet.has(edge.to)) continue;
          if (edge.from === edge.to) continue;

          const key = `${edge.from}→${edge.to}→${edge.parameter}`;
          if (existingPairs.has(key)) continue;
          existingPairs.add(key);

          edges.push({
            from: edge.from,
            to: edge.to,
            parameter: edge.parameter,
            description: edge.description,
            confidence: "medium",
            source: "llm",
          });
        }

        console.log(`  ${domain} (${chunk.length} tools): +${edges.length} new LLM edges`);
      } catch (err) {
        console.warn(`  LLM analysis failed for ${domain}: ${err}`);
      }
    }
  }

  return edges;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function dedup(edges: DependencyEdge[]): DependencyEdge[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const key = `${e.from}→${e.to}→${e.parameter}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function mergeEdges(
  explicit: DependencyEdge[],
  heuristic: DependencyEdge[],
  llm: DependencyEdge[]
): DependencyEdge[] {
  // Explicit > heuristic > llm in terms of priority (keep first seen)
  const all = [...explicit, ...heuristic, ...llm];
  return dedup(all);
}
