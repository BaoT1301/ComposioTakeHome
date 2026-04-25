export interface ToolParam {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

export interface Tool {
  slug: string;
  name: string;
  toolkit: "GITHUB" | "GOOGLESUPER";
  description: string;
  params: ToolParam[];
}

export type DependencySource = "explicit" | "heuristic" | "llm";
export type DependencyConfidence = "high" | "medium" | "low";

export interface DependencyEdge {
  from: string;
  to: string;
  parameter: string;
  description: string;
  confidence: DependencyConfidence;
  source: DependencySource;
}

export interface DependencyGraph {
  tools: Tool[];
  edges: DependencyEdge[];
  metadata: {
    generatedAt: string;
    toolCounts: { GITHUB: number; GOOGLESUPER: number };
    edgeCounts: { explicit: number; heuristic: number; llm: number };
    totalTools: number;
    totalEdges: number;
  };
}
