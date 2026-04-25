import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Tool, ToolParam } from "./types.js";

function parseParamTable(tableText: string): ToolParam[] {
  const params: ToolParam[] = [];
  const lines = tableText.split("\n");

  for (const line of lines) {
    // Match table rows that start with "| `param_name`"
    const match = line.match(/^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*(Yes|No)\s*\|\s*(.+?)\s*\|?\s*$/);
    if (!match) continue;

    const [, name, type, requiredStr, description] = match;
    params.push({
      name: name.trim(),
      type: type.trim(),
      required: requiredStr.trim() === "Yes",
      description: description.trim(),
    });
  }

  return params;
}

export function parseToolsFromMarkdown(content: string, toolkit: "GITHUB" | "GOOGLESUPER"): Tool[] {
  const tools: Tool[] = [];

  // Split into tool sections by "### " headings (tool headings are h3)
  // We split on "\n### " to avoid matching "#### " (param headings)
  const rawSections = content.split(/\n(?=### )/);

  for (const section of rawSections) {
    if (!section.startsWith("### ")) continue;

    // Extract slug
    const slugMatch = section.match(/Slug:\s*`([A-Z][A-Z0-9_]+)`/);
    if (!slugMatch) continue;
    const slug = slugMatch[1].trim();

    // Extract tool name from h3 heading (first line, strip "### ")
    const nameMatch = section.match(/^### (.+)/);
    const name = nameMatch ? nameMatch[1].trim() : slug;

    // Extract description: text between slug line and "#### Input Parameters" (or end of section)
    const descMatch = section.match(/Slug:\s*`.+?`\n\n([\s\S]+?)(?=\n####|\n###|$)/);
    const description = descMatch
      ? descMatch[1].replace(/\n+/g, " ").trim()
      : "";

    // Extract parameters from the Input Parameters table
    const inputMatch = section.match(/#### Input Parameters\n\n([\s\S]+?)(?=\n#### Output|\n### |$)/);
    const params = inputMatch ? parseParamTable(inputMatch[1]) : [];

    if (slug && name) {
      tools.push({ slug, name, toolkit, description, params });
    }
  }

  return tools;
}

export async function loadToolsFromDocs(): Promise<Tool[]> {
  const dataDir = join(process.cwd(), "data");

  const [githubContent, googleContent] = await Promise.all([
    readFile(join(dataDir, "github.md"), "utf-8"),
    readFile(join(dataDir, "googlesuper.md"), "utf-8"),
  ]);

  const githubTools = parseToolsFromMarkdown(githubContent, "GITHUB");
  const googleTools = parseToolsFromMarkdown(googleContent, "GOOGLESUPER");

  console.log(`Parsed ${githubTools.length} GitHub tools`);
  console.log(`Parsed ${googleTools.length} Google Super tools`);

  return [...githubTools, ...googleTools];
}
