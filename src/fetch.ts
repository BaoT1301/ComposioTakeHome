/**
 * Fetch tool schemas directly from the Composio REST API.
 * Falls back to the pre-parsed docs if no API key is present.
 */
import type { Tool, ToolParam } from "./types.js";

interface ComposioParam {
  type?: string;
  description?: string;
  title?: string;
}

interface ComposioInputParams {
  properties?: Record<string, ComposioParam>;
  required?: string[];
}

interface ComposioTool {
  slug: string;
  name: string;
  description: string;
  input_parameters: ComposioInputParams;
}

interface ComposioResponse {
  items: ComposioTool[];
  next_cursor: string | null;
  total_items: number;
}

async function fetchPage(
  toolkit: string,
  cursor: string | null,
  apiKey: string
): Promise<ComposioResponse> {
  const url = new URL("https://backend.composio.dev/api/v3.1/tools");
  url.searchParams.set("toolkit_slug", toolkit);
  url.searchParams.set("limit", "100");
  url.searchParams.set("toolkit_versions", "latest");
  if (cursor) url.searchParams.set("cursor", cursor);

  const res = await fetch(url.toString(), {
    headers: {
      "x-api-key": apiKey,
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) throw new Error(`Composio API error: ${res.status} ${await res.text()}`);
  const data: ComposioResponse = await res.json() as ComposioResponse;
  return data;
}

function composioToTool(raw: ComposioTool, toolkit: "GITHUB" | "GOOGLESUPER"): Tool {
  const props = raw.input_parameters?.properties ?? {};
  const required = new Set(raw.input_parameters?.required ?? []);

  const params: ToolParam[] = Object.entries(props).map(([name, def]: [string, ComposioParam]) => ({
    name,
    type: def.type ?? "string",
    required: required.has(name),
    description: def.description ?? def.title ?? "",
  }));

  return {
    slug: raw.slug,
    name: raw.name,
    toolkit,
    description: raw.description,
    params,
  };
}

export async function fetchToolsFromAPI(apiKey: string): Promise<Tool[]> {
  const toolkits: Array<"GITHUB" | "GOOGLESUPER"> = ["GITHUB", "GOOGLESUPER"];
  const all: Tool[] = [];

  for (const toolkit of toolkits) {
    console.log(`Fetching ${toolkit} tools from Composio API...`);
    let cursor: string | null = null;
    let page = 0;

    do {
      const data: ComposioResponse = await fetchPage(toolkit, cursor, apiKey);
      const tools = data.items.map((t: ComposioTool) => composioToTool(t, toolkit));
      all.push(...tools);
      cursor = data.next_cursor;
      page++;
      console.log(`  Page ${page}: ${tools.length} tools (total so far: ${all.filter((t) => t.toolkit === toolkit).length})`);
    } while (cursor);

    console.log(`  Done: ${all.filter((t) => t.toolkit === toolkit).length} total ${toolkit} tools`);
  }

  return all;
}
