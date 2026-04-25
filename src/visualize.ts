import type { DependencyGraph } from "./types.js";

const SERVICE_COLORS: Record<string, { bg: string; label: string }> = {
  "github-repos":    { bg: "#F97316", label: "GitHub · Repos" },
  "github-issues":   { bg: "#FB923C", label: "GitHub · Issues" },
  "github-pulls":    { bg: "#FBBF24", label: "GitHub · Pull Requests" },
  "github-code":     { bg: "#A78BFA", label: "GitHub · Code & Git" },
  "github-actions":  { bg: "#34D399", label: "GitHub · Actions" },
  "github-releases": { bg: "#60A5FA", label: "GitHub · Releases" },
  "github-projects": { bg: "#F472B6", label: "GitHub · Projects" },
  "github-orgs":     { bg: "#C084FC", label: "GitHub · Orgs & Teams" },
  "github-users":    { bg: "#94A3B8", label: "GitHub · Users" },
  "github-webhooks": { bg: "#FB7185", label: "GitHub · Webhooks" },
  "github-security": { bg: "#DC2626", label: "GitHub · Security" },
  "google-gmail":    { bg: "#EF4444", label: "Google · Gmail" },
  "google-calendar": { bg: "#14B8A6", label: "Google · Calendar" },
  "google-drive":    { bg: "#3B82F6", label: "Google · Drive" },
  "google-sheets":   { bg: "#22C55E", label: "Google · Sheets" },
  "google-contacts": { bg: "#8B5CF6", label: "Google · Contacts" },
  "google-docs":     { bg: "#06B6D4", label: "Google · Docs" },
  "google-analytics":{ bg: "#F59E0B", label: "Google · Analytics" },
  "google-admin":    { bg: "#6366F1", label: "Google · Admin" },
  "other":           { bg: "#475569", label: "Other" },
};

function getCategory(slug: string): string {
  const patterns: Array<[string, RegExp]> = [
    ["github-security", /GITHUB_.+(VULN|ALERT|SECRET|SCAN|SECURITY|DEPENDABOT)/i],
    ["github-actions",  /GITHUB_.+(WORKFLOW|RUN|JOB|ARTIFACT|RUNNER)/i],
    ["github-releases", /GITHUB_.+(RELEASE|ASSET)/i],
    ["github-projects", /GITHUB_.+(PROJECT|COLUMN|CARD|BOARD)/i],
    ["github-orgs",     /GITHUB_.+(ORG|TEAM|MEMBER)/i],
    ["github-users",    /GITHUB_.+(USER|FOLLOWER|FOLLOWING|EMAIL|KEY|TOKEN)/i],
    ["github-webhooks", /GITHUB_.+(HOOK|WEBHOOK|DEPLOYMENT|INVITATION)/i],
    ["github-pulls",    /GITHUB_.+(PULL|REVIEW|CHECK)/i],
    ["github-issues",   /GITHUB_.+(ISSUE|MILESTONE|ASSIGNEE|LABEL)/i],
    ["github-code",     /GITHUB_.+(COMMIT|BRANCH|TAG|BLOB|TREE|CONTENT|FILE|GIT_)/i],
    ["github-repos",    /GITHUB_/i],
    ["google-gmail",    /GOOGLESUPER_GMAIL|GOOGLESUPER_LIST_THREAD|GOOGLESUPER_LIST_MESSAGE|GOOGLESUPER_LIST_DRAFT|GOOGLESUPER_LIST_LABEL/i],
    ["google-calendar", /GOOGLESUPER_(CALENDAR|EVENTS|ACL|CALENDARLIST)/i],
    ["google-drive",    /GOOGLESUPER_(FILES|DRIVES|PERMISSION|REVISION|ABOUT|LIST_FILES|LIST_DRIVE)/i],
    ["google-sheets",   /GOOGLESUPER_(SPREADSHEET|SHEETS|VALUES|PIVOT|CHART)/i],
    ["google-contacts", /GOOGLESUPER_(PEOPLE|CONTACT|PERSON|OTHERCONTACT)/i],
    ["google-docs",     /GOOGLESUPER_(DOCUMENT|DOC)/i],
    ["google-analytics",/GOOGLESUPER_(ANALYTICS|REPORT|RUN_REPORT|BATCH)/i],
    ["google-admin",    /GOOGLESUPER_(GROUP|ORG|ADMIN|MEMBER|CUSTOMER)/i],
  ];
  for (const [cat, pat] of patterns) if (pat.test(slug)) return cat;
  return "other";
}

function buildGraphData(graph: DependencyGraph) {
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const t of graph.tools) { inDeg.set(t.slug, 0); outDeg.set(t.slug, 0); }
  for (const e of graph.edges) {
    outDeg.set(e.from, (outDeg.get(e.from) ?? 0) + 1);
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
  }
  const connected = new Set<string>();
  for (const e of graph.edges) { connected.add(e.from); connected.add(e.to); }

  const nodes = graph.tools
    .filter(t => connected.has(t.slug))
    .map(t => {
      const cat = getCategory(t.slug);
      const col = SERVICE_COLORS[cat] ?? SERVICE_COLORS["other"]!;
      const deg = (inDeg.get(t.slug) ?? 0) + (outDeg.get(t.slug) ?? 0);
      return {
        id: t.slug, name: t.name, toolkit: t.toolkit,
        category: cat, categoryLabel: col.label,
        description: t.description.slice(0, 300),
        inDegree: inDeg.get(t.slug) ?? 0,
        outDegree: outDeg.get(t.slug) ?? 0,
        degree: deg, color: col.bg,
        radius: Math.max(5, Math.min(20, 5 + Math.sqrt(deg) * 2.5)),
      };
    });

  const links = graph.edges.map(e => ({
    source: e.from, target: e.to,
    parameter: e.parameter, description: e.description,
    confidence: e.confidence, sourceType: e.source,
  }));

  return { nodes, links };
}

export function generateVisualization(graph: DependencyGraph): string {
  const { nodes, links } = buildGraphData(graph);
  const graphJson = JSON.stringify({ nodes, links });
  const meta = graph.metadata;

  const legendItems = Object.entries(SERVICE_COLORS)
    .filter(([k]) => k !== "other")
    .map(([cat, col]) => `<button class="legend-pill" data-cat="${cat}" style="--accent:${col.bg}">${col.label}</button>`)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Tool Dependency Graph — Composio</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,300..700;1,14..32,300..700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>
<script src="https://d3js.org/d3.v7.min.js"></script>
<style>
:root {
  --bg:       #07070E;
  --surface:  #0D0D1A;
  --sf2:      #13132A;
  --sf3:      #1A1A35;
  --border:   rgba(139,92,246,.13);
  --bdr2:     rgba(255,255,255,.06);
  --purple:   #8B5CF6;
  --purple-l: #A78BFA;
  --text:     #F1F5F9;
  --text-2:   #94A3B8;
  --text-3:   #475569;
  --green:    #10B981;
  --amber:    #F59E0B;
  --red:      #EF4444;
}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;background:var(--bg);color:var(--text);font-family:'Inter',system-ui,sans-serif;overflow:hidden}

/* ── Keyframes ─────────────────────────────── */
@keyframes spin    { to{transform:rotate(360deg)} }
@keyframes fadeUp  { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
@keyframes glow-pulse { 0%,100%{opacity:.5} 50%{opacity:1} }
@keyframes march   { to{stroke-dashoffset:-20} }
@keyframes ring-out{ 0%{r:0;opacity:.7} 100%{r:28px;opacity:0} }
@keyframes pop-in  { 0%{transform:scale(.6);opacity:0} 70%{transform:scale(1.08)} 100%{transform:scale(1);opacity:1} }
@keyframes slide-in{ from{opacity:0;transform:translateX(-6px)} to{opacity:1;transform:translateX(0)} }
@keyframes dot-pulse{ 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.4;transform:scale(.7)} }

/* ── Layout ───────────────────────────────── */
#app{display:flex;height:100vh}
#panel{width:310px;flex-shrink:0;display:flex;flex-direction:column;background:var(--surface);border-right:1px solid var(--border);overflow:hidden}
#canvas-wrap{flex:1;position:relative;overflow:hidden}

/* radial glow behind graph */
#canvas-wrap::before{
  content:'';position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(ellipse 60% 50% at 55% 50%, rgba(139,92,246,.06) 0%, transparent 70%);
  z-index:0;
}

/* ── Panel header ─────────────────────────── */
#panel-header{padding:18px 18px 14px;border-bottom:1px solid var(--bdr2)}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.brand-logo{
  width:30px;height:30px;border-radius:9px;flex-shrink:0;
  background:linear-gradient(135deg,#7C3AED,#4F46E5);
  display:flex;align-items:center;justify-content:center;
  box-shadow:0 0 16px rgba(139,92,246,.35);
}
.brand-logo svg{width:14px;height:14px;fill:#fff}
.brand-title{font-size:13px;font-weight:700;letter-spacing:-.02em}
.brand-sub{font-size:10px;color:var(--text-3);margin-top:2px}

.stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}
.stat{
  background:var(--sf2);border:1px solid var(--bdr2);border-radius:10px;
  padding:10px 12px;position:relative;overflow:hidden;
}
.stat::after{
  content:'';position:absolute;inset:-1px;border-radius:10px;
  background:linear-gradient(135deg,rgba(139,92,246,.08),transparent 60%);
  pointer-events:none;
}
.stat-n{font-size:21px;font-weight:700;color:var(--purple-l);letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums}
.stat-l{font-size:9.5px;color:var(--text-3);margin-top:3px;font-weight:500;text-transform:uppercase;letter-spacing:.05em}

/* ── Search ───────────────────────────────── */
#search-wrap{padding:12px 14px 8px}
.sbox{position:relative}
.sbox input{
  width:100%;background:var(--sf2);border:1px solid var(--bdr2);border-radius:10px;
  padding:8px 12px 8px 34px;color:var(--text);font-family:inherit;font-size:12.5px;
  outline:none;transition:border-color .2s,box-shadow .2s;
}
.sbox input:focus{border-color:var(--purple);box-shadow:0 0 0 3px rgba(139,92,246,.12)}
.sbox input::placeholder{color:var(--text-3)}
.sbox svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--text-3);pointer-events:none}

/* ── Filters ──────────────────────────────── */
#filter-wrap{padding:0 14px 10px}
.flabel{font-size:9.5px;font-weight:600;color:var(--text-3);text-transform:uppercase;letter-spacing:.08em;margin-bottom:7px}
.tk-row{display:flex;gap:5px}
.tk-btn{
  flex:1;font-family:inherit;font-size:10.5px;font-weight:600;padding:6px 0;
  border-radius:8px;border:1px solid var(--bdr2);background:transparent;
  color:var(--text-3);cursor:pointer;transition:all .15s;text-transform:uppercase;letter-spacing:.04em;
}
.tk-btn.active{background:var(--purple);border-color:var(--purple);color:#fff;box-shadow:0 0 12px rgba(139,92,246,.3)}
.tk-btn:hover:not(.active){border-color:var(--purple);color:var(--purple-l)}

/* confidence row */
.conf-row{display:flex;gap:5px;margin-top:8px}
.conf-btn{
  flex:1;font-family:inherit;font-size:9.5px;font-weight:600;padding:5px 0;
  border-radius:7px;border:1px solid var(--bdr2);background:transparent;
  cursor:pointer;transition:all .15s;text-transform:uppercase;letter-spacing:.04em;color:var(--text-3);
}
.conf-btn[data-src="explicit"].active   { background:rgba(16,185,129,.15); border-color:#10B981; color:#10B981 }
.conf-btn[data-src="heuristic"].active  { background:rgba(139,92,246,.15); border-color:var(--purple-l); color:var(--purple-l) }
.conf-btn[data-src="llm"].active        { background:rgba(245,158,11,.15); border-color:var(--amber); color:var(--amber) }
.conf-btn:hover:not(.active)            { border-color:var(--purple-l); color:var(--purple-l) }

/* ── Legend ───────────────────────────────── */
#legend-wrap{padding:0 14px 12px;border-bottom:1px solid var(--bdr2)}
.legend-scroll{display:flex;flex-wrap:wrap;gap:4px;max-height:110px;overflow-y:auto;padding-right:2px}
.legend-scroll::-webkit-scrollbar{width:3px}
.legend-scroll::-webkit-scrollbar-thumb{background:var(--border);border-radius:99px}
.lpill{
  font-family:inherit;font-size:9.5px;font-weight:500;padding:2.5px 8px;border-radius:99px;
  border:1px solid var(--bdr2);background:transparent;color:var(--text-2);
  cursor:pointer;transition:all .15s;white-space:nowrap;
}
.lpill:hover               { border-color:var(--accent,var(--purple));color:var(--accent,var(--purple-l)) }
.lpill.active              { background:var(--accent,var(--purple));border-color:var(--accent,var(--purple));color:#fff }
.lpill.dimmed              { opacity:.25 }

/* ── Detail panel ─────────────────────────── */
#detail-wrap{flex:1;overflow-y:auto;padding:14px}
#detail-wrap::-webkit-scrollbar{width:3px}
#detail-wrap::-webkit-scrollbar-thumb{background:var(--border);border-radius:99px}

.empty-state{text-align:center;padding:28px 14px;animation:fadeUp .4s ease}
.empty-icon{width:40px;height:40px;background:var(--sf2);border-radius:12px;display:flex;align-items:center;justify-content:center;margin:0 auto 12px}
.empty-state strong{display:block;font-size:13px;color:var(--text-2);margin-bottom:6px}
.empty-state p{font-size:11.5px;color:var(--text-3);line-height:1.65}
.empty-state em{color:var(--purple-l);font-style:normal}

.detail-anim{animation:slide-in .2s ease}
.dbadge{display:inline-flex;align-items:center;gap:5px;font-size:9.5px;font-weight:600;padding:2.5px 8px;border-radius:99px;text-transform:uppercase;letter-spacing:.04em;margin-bottom:10px}
.dslug{font-family:'JetBrains Mono',monospace;font-size:10.5px;color:var(--purple-l);word-break:break-all;margin-bottom:5px;line-height:1.45}
.dname{font-size:14px;font-weight:700;color:var(--text);margin-bottom:8px;letter-spacing:-.02em}
.ddesc{font-size:11.5px;color:var(--text-2);line-height:1.65;margin-bottom:14px}
.dsection{margin-bottom:14px}
.dstitle{font-size:9.5px;font-weight:600;color:var(--text-3);text-transform:uppercase;letter-spacing:.08em;margin-bottom:7px;display:flex;align-items:center;gap:6px}
.dstitle span{background:var(--sf2);border:1px solid var(--bdr2);border-radius:99px;padding:1px 7px;font-size:9.5px;color:var(--text-2)}

/* degree bar in detail */
.deg-row{display:flex;gap:6px;margin-bottom:12px}
.deg-box{flex:1;background:var(--sf2);border:1px solid var(--bdr2);border-radius:8px;padding:8px 10px;text-align:center}
.deg-n{font-size:18px;font-weight:700;letter-spacing:-.03em;color:var(--purple-l)}
.deg-l{font-size:9px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-3);margin-top:2px}

.dep-card{background:var(--sf2);border:1px solid var(--bdr2);border-radius:9px;padding:8px 10px;margin-bottom:4px;cursor:pointer;transition:border-color .15s,background .15s}
.dep-card:hover{border-color:var(--purple);background:var(--sf3)}
.dep-card-slug{font-family:'JetBrains Mono',monospace;font-size:9.5px;color:var(--purple-l);margin-bottom:2px;word-break:break-all}
.dep-card-param{font-size:10.5px;color:var(--text-2)}
.dep-card-param code{font-family:'JetBrains Mono',monospace;font-size:9.5px;color:var(--amber);background:rgba(245,158,11,.1);padding:1px 5px;border-radius:4px}

.dbg{display:inline-block;font-size:8.5px;font-weight:600;padding:1px 6px;border-radius:4px;text-transform:uppercase;letter-spacing:.03em;margin-left:3px;vertical-align:middle}
.dbg-explicit  {background:rgba(16,185,129,.15);color:#10B981}
.dbg-heuristic {background:rgba(139,92,246,.15);color:#A78BFA}
.dbg-llm       {background:rgba(245,158,11,.15);color:#FBBF24}
.dbg-high      {border:1px solid rgba(16,185,129,.3);color:#10B981;background:transparent}
.dbg-medium    {border:1px solid rgba(245,158,11,.3);color:#F59E0B;background:transparent}

/* ── Graph canvas ─────────────────────────── */
svg{width:100%;height:100%}
.link{fill:none;stroke-opacity:.18;stroke-linecap:round}
.link.marching{stroke-dasharray:6,5;animation:march .7s linear infinite}
.node{cursor:pointer}
.node circle.base{transition:stroke-width .15s}
.node circle.faded{opacity:.06}
.node circle.selected{stroke-width:2.5px!important}
.node text{fill:var(--text-2);font-size:7.5px;font-family:'JetBrains Mono',monospace;pointer-events:none;text-anchor:middle}
.pulse-ring{pointer-events:none;fill:none}
.pulse-ring.active{animation:ring-out .9s ease-out infinite}

/* ── Tooltip ──────────────────────────────── */
#tooltip{
  position:absolute;background:var(--surface);border:1px solid var(--border);
  border-radius:12px;padding:12px 14px;font-size:12px;pointer-events:none;
  max-width:250px;box-shadow:0 12px 40px rgba(0,0,0,.65);display:none;z-index:100;
  transition:opacity .1s;
}
.tt-cat{font-size:9.5px;color:var(--text-3);font-weight:500;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px}
.tt-slug{font-family:'JetBrains Mono',monospace;font-size:9.5px;color:var(--purple-l);margin-bottom:3px;word-break:break-all}
.tt-name{font-weight:700;color:var(--text);font-size:13px;margin-bottom:5px;letter-spacing:-.01em}
.tt-desc{color:var(--text-2);font-size:11px;line-height:1.55}
.tt-stats{margin-top:8px;display:flex;gap:10px;border-top:1px solid var(--bdr2);padding-top:8px}
.tt-stat{font-size:10px;color:var(--text-3)}
.tt-stat b{color:var(--text)}
.tt-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;vertical-align:middle}

/* ── Top bar ──────────────────────────────── */
#topbar{position:absolute;top:0;left:0;right:0;height:46px;pointer-events:none;
  background:linear-gradient(to bottom,var(--bg) 55%,transparent);
  display:flex;align-items:center;padding:0 18px;gap:10px;z-index:5}
.tb-label{font-size:11.5px;font-weight:500;color:var(--text-3)}
.tb-badge{font-size:9.5px;font-weight:600;padding:2px 8px;border-radius:99px;white-space:nowrap}
.tb-purple{background:rgba(139,92,246,.14);color:var(--purple-l);border:1px solid rgba(139,92,246,.28)}
.tb-green {background:rgba(16,185,129,.12);color:#10B981;border:1px solid rgba(16,185,129,.28)}
.tb-amber {background:rgba(245,158,11,.12);color:var(--amber);border:1px solid rgba(245,158,11,.28)}

/* ── Controls ─────────────────────────────── */
#controls{position:absolute;bottom:20px;right:18px;display:flex;flex-direction:column;gap:5px;z-index:5}
.cbtn{
  background:var(--surface);border:1px solid var(--bdr2);color:var(--text-2);
  border-radius:8px;padding:6px 13px;cursor:pointer;font-family:inherit;font-size:10.5px;
  font-weight:500;transition:all .15s;white-space:nowrap;display:flex;align-items:center;gap:6px;
}
.cbtn:hover{background:var(--sf2);color:var(--text);border-color:var(--purple)}
.cbtn.active{background:rgba(139,92,246,.15);border-color:var(--purple);color:var(--purple-l)}
.cbtn-kbd{font-size:8.5px;background:var(--sf3);border-radius:3px;padding:1px 4px;color:var(--text-3)}

/* ── Loading ──────────────────────────────── */
#loading{
  position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:14px;background:var(--bg);z-index:50;
  transition:opacity .5s;
}
#loading.fade-out{opacity:0;pointer-events:none}
#loading.gone{display:none}
.ld-logo{
  width:48px;height:48px;border-radius:14px;
  background:linear-gradient(135deg,#7C3AED,#4F46E5);
  display:flex;align-items:center;justify-content:center;
  box-shadow:0 0 30px rgba(139,92,246,.4);
  animation:glow-pulse 2s ease-in-out infinite;
}
.ld-logo svg{width:22px;height:22px;fill:#fff}
.ld-title{font-size:14px;font-weight:700;color:var(--text);letter-spacing:-.02em}
.ld-sub{font-size:11px;color:var(--text-3)}
.ld-bar-wrap{width:200px;height:3px;background:var(--sf2);border-radius:99px;overflow:hidden}
.ld-bar{height:100%;background:linear-gradient(90deg,var(--purple),var(--purple-l));border-radius:99px;width:0%;transition:width .3s ease}
.ld-dots{display:flex;gap:5px;margin-top:4px}
.ld-dot{width:5px;height:5px;border-radius:50%;background:var(--purple);animation:dot-pulse 1.2s ease-in-out infinite}
.ld-dot:nth-child(2){animation-delay:.2s}
.ld-dot:nth-child(3){animation-delay:.4s}

/* ── Explainer card ───────────────────────── */
#explainer{
  position:absolute;bottom:18px;left:18px;
  background:var(--surface);border:1px solid var(--border);border-radius:14px;
  padding:14px 16px;max-width:270px;z-index:5;
  animation:fadeUp .5s ease .8s both;
}
.ex-header{display:flex;align-items:center;gap:7px;margin-bottom:8px}
.ex-dot{width:7px;height:7px;border-radius:50%;background:var(--purple);flex-shrink:0;box-shadow:0 0 8px rgba(139,92,246,.6)}
.ex-title{font-size:12px;font-weight:700;color:var(--text)}
.ex-close{margin-left:auto;background:none;border:none;color:var(--text-3);cursor:pointer;font-size:16px;line-height:1;padding:0 2px}
.ex-close:hover{color:var(--text)}
.ex-body{font-size:11px;color:var(--text-2);line-height:1.7}
.ex-row{display:flex;align-items:center;gap:7px;margin-top:7px;font-size:10.5px;color:var(--text-3)}
.ex-row b{color:var(--text-2)}
#explainer.hidden{display:none}

/* ── Kbd hint ─────────────────────────────── */
#kbd-hint{
  position:absolute;bottom:18px;left:50%;transform:translateX(-50%);
  display:flex;gap:10px;z-index:5;opacity:0;
  animation:fadeUp .4s ease 1.5s forwards;
}
.kh{font-size:9.5px;color:var(--text-3);display:flex;align-items:center;gap:4px}
.kh kbd{background:var(--sf2);border:1px solid var(--bdr2);border-radius:4px;padding:1px 5px;font-family:inherit;font-size:9px}
</style>
</head>
<body>
<div id="app">

<!-- ── Left panel ── -->
<div id="panel">
  <div id="panel-header">
    <div class="brand">
      <div class="brand-logo">
        <svg viewBox="0 0 16 16"><path d="M8 1.5L14.5 5.25V10.75L8 14.5L1.5 10.75V5.25L8 1.5Z"/></svg>
      </div>
      <div>
        <div class="brand-title">Tool Dependency Graph</div>
        <div class="brand-sub">Composio · GitHub &amp; Google Super</div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="stat-n" data-target="${meta.totalTools}">0</div><div class="stat-l">Tools Analyzed</div></div>
      <div class="stat"><div class="stat-n" data-target="${meta.totalEdges}">0</div><div class="stat-l">Dependencies</div></div>
      <div class="stat"><div class="stat-n" data-target="${meta.toolCounts.GITHUB}">0</div><div class="stat-l">GitHub Tools</div></div>
      <div class="stat"><div class="stat-n" data-target="${meta.toolCounts.GOOGLESUPER}">0</div><div class="stat-l">Google Tools</div></div>
    </div>
  </div>

  <div id="search-wrap">
    <div class="sbox">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      <input id="search" type="text" placeholder="Search tools…" autocomplete="off"/>
    </div>
  </div>

  <div id="filter-wrap">
    <div class="flabel">Toolkit</div>
    <div class="tk-row">
      <button class="tk-btn active" data-tk="all">All</button>
      <button class="tk-btn" data-tk="GITHUB">GitHub</button>
      <button class="tk-btn" data-tk="GOOGLESUPER">Google</button>
    </div>
    <div class="flabel" style="margin-top:10px">Edge source</div>
    <div class="conf-row">
      <button class="conf-btn" data-src="explicit">Explicit</button>
      <button class="conf-btn" data-src="heuristic">Heuristic</button>
      <button class="conf-btn" data-src="llm">LLM</button>
    </div>
  </div>

  <div id="legend-wrap">
    <div class="flabel" style="margin-bottom:7px">Service category</div>
    <div class="legend-scroll">${legendItems}</div>
  </div>

  <div id="detail-wrap">
    <div id="detail-content">
      <div class="empty-state">
        <div class="empty-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.22 4.22l2.12 2.12m11.32 11.32 2.12 2.12M2 12h3m14 0h3M4.22 19.78l2.12-2.12m11.32-11.32 2.12-2.12"/></svg>
        </div>
        <strong>Click any node to explore</strong>
        <p>Each node is a Composio tool.<br/>Arrows show which tool to call <em>first</em> to get a required parameter ID.</p>
        <p style="margin-top:10px;font-size:10.5px">Try: search <em>GMAIL_SEND</em> to see what it depends on.</p>
      </div>
    </div>
  </div>
</div>

<!-- ── Canvas ── -->
<div id="canvas-wrap">
  <div id="topbar">
    <span class="tb-label">3-pass AI analysis</span>
    <span class="tb-badge tb-green">${meta.edgeCounts?.explicit ?? 0} explicit</span>
    <span class="tb-badge tb-purple">${meta.edgeCounts?.heuristic ?? 0} heuristic</span>
    <span class="tb-badge tb-amber">GPT-4o · ${meta.edgeCounts?.llm ?? 0} LLM</span>
  </div>

  <svg id="graph-svg"></svg>
  <div id="tooltip"></div>

  <div id="explainer">
    <div class="ex-header">
      <div class="ex-dot"></div>
      <div class="ex-title">How to read this graph</div>
      <button class="ex-close" onclick="document.getElementById('explainer').classList.add('hidden')">×</button>
    </div>
    <div class="ex-body">
      <strong style="color:var(--text)">A → B</strong> means: call <strong style="color:var(--purple-l)">A</strong> first to get a parameter needed by <strong style="color:var(--purple-l)">B</strong>.
      <div class="ex-row"><b>Node size</b> = connection count</div>
      <div class="ex-row"><b>Colors</b> = service (GitHub / Google)</div>
      <div class="ex-row"><b>Drag nodes</b> · scroll to zoom · click to inspect</div>
    </div>
  </div>

  <div id="kbd-hint">
    <div class="kh"><kbd>Esc</kbd> deselect</div>
    <div class="kh"><kbd>L</kbd> labels</div>
    <div class="kh"><kbd>H</kbd> hub nodes</div>
    <div class="kh"><kbd>R</kbd> reset view</div>
  </div>

  <div id="controls">
    <button class="cbtn" id="hub-btn" onclick="toggleHubs()">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="16" r="2"/><circle cx="5" cy="16" r="2"/><line x1="12" y1="7" x2="12" y2="9"/><line x1="17.5" y1="14.5" x2="14" y2="12.8"/><line x1="6.5" y1="14.5" x2="10" y2="12.8"/></svg>
      Hub nodes
      <span class="cbtn-kbd">H</span>
    </button>
    <button class="cbtn" id="label-btn" onclick="toggleLabels()">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M4 7h16M4 12h10M4 17h6"/></svg>
      Labels
      <span class="cbtn-kbd">L</span>
    </button>
    <button class="cbtn" onclick="resetZoom()">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="8"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="12" x2="14" y2="14"/></svg>
      Reset view
      <span class="cbtn-kbd">R</span>
    </button>
  </div>

  <!-- Loading screen -->
  <div id="loading">
    <div class="ld-logo">
      <svg viewBox="0 0 16 16"><path d="M8 1.5L14.5 5.25V10.75L8 14.5L1.5 10.75V5.25L8 1.5Z"/></svg>
    </div>
    <div class="ld-title">Building dependency graph…</div>
    <div class="ld-sub" id="ld-sub">Running force simulation</div>
    <div class="ld-bar-wrap"><div class="ld-bar" id="ld-bar"></div></div>
    <div class="ld-dots"><div class="ld-dot"></div><div class="ld-dot"></div><div class="ld-dot"></div></div>
  </div>
</div>
</div>

<script>
const G = ${graphJson};

// ── Lookups ──────────────────────────────────
const nodeById = new Map(G.nodes.map(n => [n.id, n]));
const linksFrom = new Map(), linksTo = new Map();
for (const l of G.links) {
  const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target;
  if (!linksFrom.has(s)) linksFrom.set(s, []);
  linksFrom.get(s).push(l);
  if (!linksTo.has(t)) linksTo.set(t, []);
  linksTo.get(t).push(l);
}

// hub threshold: top 15% by degree
const sorted = [...G.nodes].sort((a,b) => b.degree - a.degree);
const HUB_THRESHOLD = sorted[Math.floor(sorted.length * 0.15)]?.degree ?? 10;

// ── State ────────────────────────────────────
let selected = null, tkFilter = 'all', catFilter = null, srcFilter = null;
let query = '', showLabels = false, hubMode = false, sim = null;
let linkSel, nodeG;

// ── Animated counter ─────────────────────────
function animCount(el, target, dur = 1400) {
  const start = performance.now();
  const frame = t => {
    const p = Math.min((t - start) / dur, 1);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(e * target).toLocaleString();
    if (p < 1) requestAnimationFrame(frame);
    else el.textContent = target.toLocaleString();
  };
  requestAnimationFrame(frame);
}
setTimeout(() => {
  document.querySelectorAll('.stat-n[data-target]').forEach(el => {
    animCount(el, +el.dataset.target);
  });
}, 300);

// ── D3 setup ─────────────────────────────────
const svg = d3.select('#graph-svg');
const g = svg.append('g');
const zoom = d3.zoom().scaleExtent([0.03, 6]).on('zoom', e => g.attr('transform', e.transform));
svg.call(zoom);

function resetZoom() {
  const W = svg.node().clientWidth, H = svg.node().clientHeight;
  svg.transition().duration(600).ease(d3.easeCubicOut)
    .call(zoom.transform, d3.zoomIdentity.translate(W/2, H/2).scale(0.55).translate(-W/2, -H/2));
}

// Markers
const defs = svg.append('defs');
function addMarker(id, color, opacity = 0.7) {
  defs.append('marker').attr('id', id).attr('viewBox', '-0 -5 10 10')
    .attr('refX', 17).attr('refY', 0).attr('orient', 'auto')
    .attr('markerWidth', 5).attr('markerHeight', 5)
    .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', color).attr('fill-opacity', opacity);
}
addMarker('arrow-default', '#334155');
addMarker('arrow-hl', '#8B5CF6');
addMarker('arrow-explicit', '#10B981', 0.9);
addMarker('arrow-heuristic', '#A78BFA', 0.9);
addMarker('arrow-llm', '#F59E0B', 0.9);

// ── Visible sets ─────────────────────────────
function visNodes() {
  return G.nodes.filter(n => {
    if (hubMode && n.degree < HUB_THRESHOLD) return false;
    if (tkFilter !== 'all' && n.toolkit !== tkFilter) return false;
    if (catFilter && n.category !== catFilter) return false;
    if (query) { const q = query.toLowerCase(); return n.id.toLowerCase().includes(q) || n.name.toLowerCase().includes(q); }
    return true;
  });
}
function visLinks(ids) {
  return G.links.filter(l => {
    const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target;
    if (!ids.has(s) || !ids.has(t)) return false;
    if (srcFilter && l.sourceType !== srcFilter) return false;
    return true;
  });
}

// ── Render ────────────────────────────────────
function render() {
  const vn = visNodes(), ids = new Set(vn.map(n => n.id));
  const vl = visLinks(ids);
  if (sim) sim.stop();
  g.selectAll('*').remove();

  // edges
  linkSel = g.append('g').selectAll('line').data(vl).join('line')
    .attr('class', 'link')
    .attr('stroke', l => {
      if (srcFilter === 'explicit')  return '#10B981';
      if (srcFilter === 'heuristic') return '#A78BFA';
      if (srcFilter === 'llm')       return '#F59E0B';
      return '#1E2035';
    })
    .attr('stroke-width', 1.2)
    .attr('marker-end', l => {
      if (srcFilter === 'explicit')  return 'url(#arrow-explicit)';
      if (srcFilter === 'heuristic') return 'url(#arrow-heuristic)';
      if (srcFilter === 'llm')       return 'url(#arrow-llm)';
      return 'url(#arrow-default)';
    });

  // nodes
  nodeG = g.append('g').selectAll('g').data(vn).join('g').attr('class', 'node')
    .call(d3.drag().on('start', dStart).on('drag', dDrag).on('end', dEnd))
    .on('click', (e, d) => { e.stopPropagation(); pick(d); })
    .on('mouseover', showTT).on('mousemove', moveTT).on('mouseout', hideTT);

  // pulse ring (behind circle)
  nodeG.append('circle').attr('class', 'pulse-ring')
    .attr('r', d => d.radius).attr('stroke', d => d.color).attr('stroke-width', 1.5);

  // main circle — start at r=0, animate in
  nodeG.append('circle').attr('class', 'base')
    .attr('r', 0)
    .attr('fill', d => d.color + '1E')
    .attr('stroke', d => d.color)
    .attr('stroke-width', 1.5)
    .transition().duration(500).delay((_, i) => Math.min(i * 0.4, 300)).ease(d3.easeBackOut.overshoot(1.2))
    .attr('r', d => d.radius);

  // labels
  nodeG.append('text')
    .text(d => { const parts = d.id.split('_'); return parts.slice(-2).join('_').slice(0, 16); })
    .attr('dy', d => d.radius + 10)
    .style('display', showLabels ? null : 'none');

  svg.on('click', () => { selected = null; clearHL(); clearDetail(); });

  const W = svg.node().clientWidth, H = svg.node().clientHeight;
  const ldBar = document.getElementById('ld-bar');
  const ldSub = document.getElementById('ld-sub');
  const loading = document.getElementById('loading');
  loading.classList.remove('fade-out', 'gone');

  sim = d3.forceSimulation(vn)
    .force('link', d3.forceLink(vl).id(d => d.id).distance(60).strength(0.35))
    .force('charge', d3.forceManyBody().strength(d => -80 - d.degree * 4).distanceMax(300))
    .force('center', d3.forceCenter(W / 2, H / 2))
    .force('collide', d3.forceCollide(d => d.radius + 4).strength(0.7))
    .on('tick', () => {
      tick();
      const alpha = sim.alpha();
      const prog = Math.round((1 - alpha / sim.alphaMax()) * 100);
      if (ldBar) ldBar.style.width = Math.min(prog, 95) + '%';
      if (ldSub) ldSub.textContent = \`Simulating physics… \${Math.min(prog, 95)}%\`;
    })
    .on('end', () => {
      if (ldBar) ldBar.style.width = '100%';
      if (ldSub) ldSub.textContent = 'Done!';
      setTimeout(() => {
        loading.classList.add('fade-out');
        setTimeout(() => loading.classList.add('gone'), 500);
      }, 300);
    });
}

function tick() {
  linkSel.attr('x1', d => d.source.x).attr('y1', d => d.source.y)
         .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
  nodeG.attr('transform', d => \`translate(\${d.x},\${d.y})\`);
}
function dStart(e, d) { if (!e.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; }
function dDrag(e, d)  { d.fx = e.x; d.fy = e.y; }
function dEnd(e, d)   { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null; }

// ── Highlight ─────────────────────────────────
function pick(d) {
  selected = d.id;
  const nb = new Set([d.id]);
  const myLinks = [...(linksFrom.get(d.id) ?? []), ...(linksTo.get(d.id) ?? [])];
  for (const l of myLinks) { nb.add(l.source?.id ?? l.source); nb.add(l.target?.id ?? l.target); }

  nodeG.selectAll('circle.base')
    .attr('class', n => 'base ' + (n.id === d.id ? 'selected' : nb.has(n.id) ? '' : 'faded'))
    .attr('stroke-width', n => n.id === d.id ? 2.5 : 1.5)
    .attr('filter', n => n.id === d.id ? \`drop-shadow(0 0 8px \${n.color}88)\` : null);

  nodeG.selectAll('circle.pulse-ring')
    .attr('class', n => 'pulse-ring ' + (n.id === d.id ? 'active' : ''))
    .attr('stroke', n => n.color)
    .attr('stroke-width', n => n.id === d.id ? 1.5 : 0);

  linkSel
    .attr('class', l => {
      const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target;
      return 'link' + ((s === d.id || t === d.id) ? ' marching' : '');
    })
    .attr('stroke', l => {
      const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target;
      if (s === d.id || t === d.id) {
        if (l.sourceType === 'explicit')  return '#10B981';
        if (l.sourceType === 'heuristic') return '#A78BFA';
        if (l.sourceType === 'llm')       return '#F59E0B';
        return '#8B5CF6';
      }
      return '#0F1020';
    })
    .attr('stroke-opacity', l => { const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target; return (s === d.id || t === d.id) ? 0.9 : 0.04; })
    .attr('stroke-width',   l => { const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target; return (s === d.id || t === d.id) ? 2.2 : 1; })
    .attr('marker-end', l => {
      const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target;
      if (s === d.id || t === d.id) {
        if (l.sourceType === 'explicit')  return 'url(#arrow-explicit)';
        if (l.sourceType === 'heuristic') return 'url(#arrow-heuristic)';
        if (l.sourceType === 'llm')       return 'url(#arrow-llm)';
        return 'url(#arrow-hl)';
      }
      return 'url(#arrow-default)';
    });

  showDetail(d.id);
}

function clearHL() {
  if (!nodeG) return;
  nodeG.selectAll('circle.base').attr('class', 'base').attr('stroke-width', 1.5).attr('filter', null).attr('opacity', 1);
  nodeG.selectAll('circle.pulse-ring').attr('class', 'pulse-ring').attr('stroke-width', 0);
  linkSel.attr('class', 'link').attr('stroke', '#1E2035').attr('stroke-opacity', 0.18)
    .attr('stroke-width', 1.2).attr('marker-end', 'url(#arrow-default)');
}

// ── Detail panel ──────────────────────────────
const sbg = s => \`<span class="dbg dbg-\${s}">\${s}</span>\`;
const cbg = c => \`<span class="dbg dbg-\${c}">\${c}</span>\`;

function showDetail(id) {
  const n = nodeById.get(id); if (!n) return;
  const incoming = (linksTo.get(id) ?? []).map(l => ({ tool: l.source?.id ?? l.source, param: l.parameter, src: l.sourceType, conf: l.confidence }));
  const outgoing = (linksFrom.get(id) ?? []).map(l => ({ tool: l.target?.id ?? l.target, param: l.parameter, src: l.sourceType, conf: l.confidence }));

  const cards = (items, dir) => {
    if (!items.length) return \`<p style="color:var(--text-3);font-size:11px;padding:4px 0">None in current view</p>\`;
    return items.slice(0, 25).map(x => \`
      <div class="dep-card" onclick="jumpTo('\${x.tool}')">
        <div class="dep-card-slug">\${x.tool}</div>
        <div class="dep-card-param">\${dir} <code>\${x.param}</code> \${sbg(x.src)}\${cbg(x.conf)}</div>
      </div>\`).join('');
  };

  document.getElementById('detail-content').innerHTML = \`<div class="detail-anim">
    <div class="dbadge" style="background:\${n.color}22;color:\${n.color};border:1px solid \${n.color}44">\${n.categoryLabel}</div>
    <div class="dslug">\${n.id}</div>
    <div class="dname">\${n.name}</div>
    <div class="ddesc">\${n.description || 'No description available.'}</div>
    <div class="deg-row">
      <div class="deg-box"><div class="deg-n">\${incoming.length}</div><div class="deg-l">Prerequisites</div></div>
      <div class="deg-box"><div class="deg-n">\${outgoing.length}</div><div class="deg-l">Unlocks</div></div>
    </div>
    <div class="dsection">
      <div class="dstitle">Must call first <span>\${incoming.length}</span></div>
      \${cards(incoming, 'provides')}
    </div>
    <div class="dsection">
      <div class="dstitle">Unlocks these tools <span>\${outgoing.length}</span></div>
      \${cards(outgoing, 'needs')}
    </div>
  </div>\`;
}

function clearDetail() {
  document.getElementById('detail-content').innerHTML = \`
    <div class="empty-state">
      <div class="empty-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.22 4.22l2.12 2.12m11.32 11.32 2.12 2.12M2 12h3m14 0h3M4.22 19.78l2.12-2.12m11.32-11.32 2.12-2.12"/></svg></div>
      <strong>Click any node to explore</strong>
      <p>Each node is a Composio tool.<br/>Arrows show which tool to call <em>first</em> to get a required parameter ID.</p>
    </div>\`;
}

function jumpTo(id) {
  const n = nodeById.get(id); if (!n) return;
  selected = id; pick(n);
  const x = n.x ?? 0, y = n.y ?? 0, W = svg.node().clientWidth, H = svg.node().clientHeight;
  svg.transition().duration(500).ease(d3.easeCubicOut)
    .call(zoom.transform, d3.zoomIdentity.translate(W / 2 - x * 1.2, H / 2 - y * 1.2).scale(1.2));
}

// ── Tooltip ───────────────────────────────────
const tt = document.getElementById('tooltip');
function showTT(e, d) {
  const inD = (linksTo.get(d.id) ?? []).length, outD = (linksFrom.get(d.id) ?? []).length;
  tt.style.display = 'block';
  tt.innerHTML = \`
    <div class="tt-cat"><span class="tt-dot" style="background:\${d.color}"></span>\${d.categoryLabel}</div>
    <div class="tt-slug">\${d.id}</div>
    <div class="tt-name">\${d.name}</div>
    <div class="tt-desc">\${d.description.slice(0, 110)}\${d.description.length > 110 ? '…' : ''}</div>
    <div class="tt-stats">
      <div class="tt-stat">Needs <b>\${inD}</b> prerequisite\${inD !== 1 ? 's' : ''}</div>
      <div class="tt-stat">Unlocks <b>\${outD}</b> tool\${outD !== 1 ? 's' : ''}</div>
    </div>\`;
}
function moveTT(e) {
  const wrap = document.getElementById('canvas-wrap').getBoundingClientRect();
  let x = e.clientX - wrap.left + 14, y = e.clientY - wrap.top + 14;
  if (x + 260 > wrap.width) x = e.clientX - wrap.left - 270;
  tt.style.left = x + 'px'; tt.style.top = y + 'px';
}
function hideTT() { tt.style.display = 'none'; }

// ── Toggles ───────────────────────────────────
function toggleLabels() {
  showLabels = !showLabels;
  if (nodeG) nodeG.selectAll('text').style('display', showLabels ? null : 'none');
  document.getElementById('label-btn').classList.toggle('active', showLabels);
}
function toggleHubs() {
  hubMode = !hubMode;
  document.getElementById('hub-btn').classList.toggle('active', hubMode);
  render();
}

// ── Filters ───────────────────────────────────
document.querySelectorAll('.tk-btn').forEach(b => b.addEventListener('click', () => {
  tkFilter = b.dataset.tk;
  document.querySelectorAll('.tk-btn').forEach(x => x.classList.toggle('active', x === b));
  render();
}));

document.querySelectorAll('.conf-btn').forEach(b => b.addEventListener('click', () => {
  const src = b.dataset.src;
  srcFilter = srcFilter === src ? null : src;
  document.querySelectorAll('.conf-btn').forEach(x => x.classList.toggle('active', x.dataset.src === srcFilter && srcFilter !== null));
  render();
}));

document.querySelectorAll('.lpill').forEach(b => b.addEventListener('click', () => {
  const cat = b.dataset.cat;
  catFilter = catFilter === cat ? null : cat;
  document.querySelectorAll('.lpill').forEach(x => {
    x.classList.toggle('active', x.dataset.cat === catFilter && catFilter !== null);
    x.classList.toggle('dimmed', catFilter !== null && x.dataset.cat !== catFilter);
  });
  render();
}));

document.getElementById('search').addEventListener('input', e => {
  query = e.target.value.trim();
  render();
});

// ── Keyboard shortcuts ────────────────────────
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'Escape') { selected = null; clearHL(); clearDetail(); }
  if (e.key === 'l' || e.key === 'L') toggleLabels();
  if (e.key === 'h' || e.key === 'H') toggleHubs();
  if (e.key === 'r' || e.key === 'R') resetZoom();
});

// ── Init ─────────────────────────────────────
render();
</script>
</body>
</html>`;
}
