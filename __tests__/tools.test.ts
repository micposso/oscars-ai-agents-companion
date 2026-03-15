import { describe, it, expect, beforeAll } from "vitest";
import {
  webSearchTool,
  challengeClaimTool,
  citeSourceTool,
  agentTools,
  getCitations,
} from "@/lib/tools";

beforeAll(() => {
  if (!process.env.TAVILY_API_KEY || process.env.TAVILY_API_KEY.startsWith("your_")) {
    throw new Error(
      "TAVILY_API_KEY is not set in .env.local — add a real key before running tests"
    );
  }
});

describe("agentTools export", () => {
  it("exports an array of 3 tools with the correct names", () => {
    expect(agentTools).toHaveLength(3);
    expect(agentTools.map((t) => t.name)).toEqual([
      "web_search",
      "challenge_claim",
      "cite_source",
    ]);
  });
});

describe("web_search", () => {
  it("returns results containing title, URL, and snippet", async () => {
    const result = await webSearchTool.invoke({ query: "2024 Oscar Best Picture winner" });

    expect(typeof result).toBe("string");
    expect(result).toMatch(/Title:/);
    expect(result).toMatch(/URL:/);
    expect(result).toMatch(/Snippet:/);
  });

  it("returns at most 3 results", async () => {
    const result = await webSearchTool.invoke({ query: "Academy Awards history" });
    const titleCount = (result.match(/^Title:/gm) ?? []).length;
    expect(titleCount).toBeLessThanOrEqual(3);
  });
});

describe("challenge_claim", () => {
  it("appends counter-evidence framing and returns results", async () => {
    const result = await challengeClaimTool.invoke({
      claim: "Oppenheimer deserved Best Picture 2024",
    });

    expect(typeof result).toBe("string");
    expect(result).toMatch(/Title:/);
    expect(result).toMatch(/URL:/);
    expect(result).toMatch(/Snippet:/);
  });
});

describe("cite_source", () => {
  it("records a citation and returns a confirmation string", async () => {
    const result = await citeSourceTool.invoke({
      agent_name: "test_agent",
      url: "https://example.com/oscars",
      summary: "Example summary of Oscar results",
    });

    expect(result).toContain("test_agent");
    expect(result).toContain("https://example.com/oscars");
  });

  it("stores the citation in the getCitations() map", async () => {
    await citeSourceTool.invoke({
      agent_name: "test_agent",
      url: "https://example.com/another",
      summary: "Another source",
    });

    const citations = getCitations();
    expect(citations["test_agent"]).toBeDefined();
    expect(citations["test_agent"].length).toBeGreaterThanOrEqual(2);
    expect(citations["test_agent"].some((c) => c.url === "https://example.com/oscars")).toBe(true);
  });

  it("tracks citations separately per agent", async () => {
    await citeSourceTool.invoke({
      agent_name: "other_agent",
      url: "https://example.com/other",
      summary: "Other agent source",
    });

    const citations = getCitations();
    expect(citations["other_agent"]).toHaveLength(1);
    expect(citations["test_agent"].length).toBeGreaterThanOrEqual(2);
  });
});
