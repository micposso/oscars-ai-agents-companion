import { tool } from "@langchain/core/tools";
import { tavily } from "@tavily/core";
import { z } from "zod";

// Module-level citations map: agentName -> list of { url, summary }
const citations: Record<string, { url: string; summary: string }[]> = {};

type TavilyResult = { title: string; url: string; content: string };

function getClient() {
  return tavily({ apiKey: process.env.TAVILY_API_KEY ?? "" });
}

function formatResults(results: TavilyResult[]): string {
  return results
    .slice(0, 3)
    .map((r) => `Title: ${r.title}\nURL: ${r.url}\nSnippet: ${r.content}`)
    .join("\n\n");
}

export const webSearchTool = tool(
  async ({ query }: { query: string }) => {
    const response = await getClient().search(query, { maxResults: 3 });
    return formatResults(response.results as TavilyResult[]);
  },
  {
    name: "web_search",
    description:
      "Search the web for a query. Returns the top 3 results with title, URL, and snippet.",
    schema: z.object({
      query: z.string().describe("The search query"),
    }),
  }
);

export const challengeClaimTool = tool(
  async ({ claim }: { claim: string }) => {
    const query = `${claim} counter-evidence OR criticism`;
    const response = await getClient().search(query, { maxResults: 3 });
    return formatResults(response.results as TavilyResult[]);
  },
  {
    name: "challenge_claim",
    description:
      "Push back on a prior agent's claim by searching for counter-evidence or criticism. Pass the original claim as the input.",
    schema: z.object({
      claim: z.string().describe("The claim to challenge"),
    }),
  }
);

export const citeSourceTool = tool(
  async ({
    agent_name,
    url,
    summary,
  }: {
    agent_name: string;
    url: string;
    summary: string;
  }) => {
    if (!citations[agent_name]) {
      citations[agent_name] = [];
    }
    citations[agent_name].push({ url, summary });
    return `Citation recorded for agent "${agent_name}": ${url}`;
  },
  {
    name: "cite_source",
    description:
      "Record a source citation for the calling agent. Stores the URL and a brief summary so the summarizer can reference real sources.",
    schema: z.object({
      agent_name: z.string().describe("The name of the agent recording this citation"),
      url: z.string().describe("The URL of the source"),
      summary: z
        .string()
        .describe("A brief summary of what was found at this source"),
    }),
  }
);

export const agentTools = [webSearchTool, challengeClaimTool, citeSourceTool];

export function getCitations(): Record<
  string,
  { url: string; summary: string }[]
> {
  return citations;
}
