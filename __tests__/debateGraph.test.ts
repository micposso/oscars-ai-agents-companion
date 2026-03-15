import { describe, it, expect, vi, beforeEach } from "vitest";
import { AIMessage } from "@langchain/core/messages";

// ─── Mocks ────────────────────────────────────────────────────────────────────
// vi.hoisted ensures these exist when the hoisted vi.mock factories execute

const { mockInvoke, mockGetCitations } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockGetCitations: vi.fn(),
}));

vi.mock("@langchain/langgraph/prebuilt", () => ({
  createReactAgent: vi.fn(() => ({ invoke: mockInvoke })),
}));

vi.mock("@langchain/anthropic", () => ({ ChatAnthropic: vi.fn() }));
vi.mock("@langchain/openai", () => ({ ChatOpenAI: vi.fn() }));
vi.mock("@langchain/google-genai", () => ({ ChatGoogleGenerativeAI: vi.fn() }));

vi.mock("@/lib/tools", () => ({
  agentTools: [],
  getCitations: mockGetCitations,
}));

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import {
  debateGraph,
  DebateState,
  parseScore,
  parseUnverifiedClaims,
  parseOdds,
} from "@/lib/debateGraph";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const NOMINEES = ["Oppenheimer", "Poor Things", "Anatomy of a Fall", "The Zone of Interest"];

const MOCK_CLAUDE_TEXT = `\
Oppenheimer is a singular achievement in cinematographic scope and directorial ambition. \
Nolan's use of practical effects over CGI marks a commitment to the craft that the Academy \
has historically rewarded.

CONFIDENCE: 9/10
UNVERIFIED: Poor Things won the Palme d'Or`;

const MOCK_GPT_TEXT = `\
Academy voters skew toward prestige biopics with strong guild support. \
The DGA nomination is a reliable predictor — Oppenheimer swept the precursors.

CONFIDENCE: 7/10
UNVERIFIED: Anatomy of a Fall was poorly received by US critics`;

const MOCK_GEMINI_TEXT = `\
Oppenheimer's $950M box office and 94% audience score on Rotten Tomatoes signal \
unprecedented crossover appeal for a three-hour arthouse film.

CONFIDENCE: 8/10`;

const MOCK_ODDSMAKER_TEXT = `\
Weighing all three arguments and precursor data, Oppenheimer is the clear frontrunner.

ODDS_JSON: {"Oppenheimer": 0.60, "Poor Things": 0.20, "Anatomy of a Fall": 0.12, "The Zone of Interest": 0.08}`;

// ─── parseScore ───────────────────────────────────────────────────────────────

describe("parseScore", () => {
  it("parses a standard CONFIDENCE line", () => {
    expect(parseScore("some text\nCONFIDENCE: 8/10")).toBe(8);
  });

  it("parses a decimal score", () => {
    expect(parseScore("CONFIDENCE: 7.5/10")).toBe(7.5);
  });

  it("is case-insensitive", () => {
    expect(parseScore("confidence: 6/10")).toBe(6);
  });

  it("clamps scores above 10 to 10", () => {
    expect(parseScore("CONFIDENCE: 15/10")).toBe(10);
  });

  it("clamps negative scores to 0", () => {
    expect(parseScore("CONFIDENCE: -2/10")).toBe(0);
  });

  it("returns 7 when no CONFIDENCE line is present", () => {
    expect(parseScore("No score here")).toBe(7);
  });
});

// ─── parseUnverifiedClaims ────────────────────────────────────────────────────

describe("parseUnverifiedClaims", () => {
  it("extracts a single UNVERIFIED claim", () => {
    expect(parseUnverifiedClaims("UNVERIFIED: Poor Things won the Palme d'Or")).toEqual([
      "Poor Things won the Palme d'Or",
    ]);
  });

  it("extracts multiple claims", () => {
    const text = "UNVERIFIED: Claim one\nsome text\nUNVERIFIED: Claim two";
    expect(parseUnverifiedClaims(text)).toEqual(["Claim one", "Claim two"]);
  });

  it("is case-insensitive", () => {
    expect(parseUnverifiedClaims("unverified: lower case claim")).toEqual(["lower case claim"]);
  });

  it("returns an empty array when there are no UNVERIFIED lines", () => {
    expect(parseUnverifiedClaims("Everything checks out.")).toEqual([]);
  });
});

// ─── parseOdds ────────────────────────────────────────────────────────────────

describe("parseOdds", () => {
  it("parses a valid ODDS_JSON block", () => {
    const text = `Analysis here.\nODDS_JSON: {"Oppenheimer": 0.6, "Poor Things": 0.4}`;
    const odds = parseOdds(text, ["Oppenheimer", "Poor Things"]);
    expect(odds["Oppenheimer"]).toBeCloseTo(0.6);
    expect(odds["Poor Things"]).toBeCloseTo(0.4);
  });

  it("normalizes probabilities that do not sum to 1", () => {
    const text = `ODDS_JSON: {"A": 2, "B": 2, "C": 1}`;
    const odds = parseOdds(text, ["A", "B", "C"]);
    expect(odds["A"]).toBeCloseTo(0.4);
    expect(odds["B"]).toBeCloseTo(0.4);
    expect(odds["C"]).toBeCloseTo(0.2);
    const total = Object.values(odds).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1.0);
  });

  it("falls back to equal distribution when ODDS_JSON is missing", () => {
    const odds = parseOdds("No odds here.", ["A", "B", "C", "D"]);
    Object.values(odds).forEach((v) => expect(v).toBeCloseTo(0.25));
  });

  it("falls back to equal distribution when ODDS_JSON is malformed JSON", () => {
    const odds = parseOdds("ODDS_JSON: {bad json}", ["X", "Y"]);
    expect(odds["X"]).toBeCloseTo(0.5);
    expect(odds["Y"]).toBeCloseTo(0.5);
  });

  it("handles a single nominee", () => {
    const odds = parseOdds("No odds.", ["SoloFilm"]);
    expect(odds["SoloFilm"]).toBeCloseTo(1.0);
  });
});

// ─── DebateState reducers ─────────────────────────────────────────────────────

describe("DebateState reducers", () => {
  // LangGraph stores the reducer under `.operator` on each channel spec (not in TS types, cast via any)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const op = (key: keyof typeof DebateState.spec) => (DebateState.spec[key] as any).operator;

  it("arguments reducer merges without clobbering other agents", () => {
    const initial = {
      claude: { text: "claude arg", sources: [], score: 9 },
      gpt: { text: "", sources: [], score: 0 },
      gemini: { text: "", sources: [], score: 0 },
    };
    const update = { gpt: { text: "gpt arg", sources: ["https://x.com"], score: 7 } };
    const merged = op("arguments")(initial, update);
    expect(merged.claude.text).toBe("claude arg");
    expect(merged.gpt.text).toBe("gpt arg");
    expect(merged.gemini.text).toBe("");
  });

  it("unverified_claims reducer accumulates across agents", () => {
    expect(op("unverified_claims")(["claim A"], ["claim B", "claim C"])).toEqual([
      "claim A",
      "claim B",
      "claim C",
    ]);
  });

  it("messages reducer appends", () => {
    const a = [new AIMessage("first")];
    const b = [new AIMessage("second")];
    expect(op("messages")(a, b)).toHaveLength(2);
  });

  it("nominees reducer replaces entirely", () => {
    expect(op("nominees")(["old"], ["new A", "new B"])).toEqual(["new A", "new B"]);
  });

  it("odds reducer replaces entirely", () => {
    expect(op("odds")({ A: 0.5, B: 0.5 }, { A: 0.8, B: 0.1, C: 0.1 })).toEqual({
      A: 0.8,
      B: 0.1,
      C: 0.1,
    });
  });
});

// ─── Full graph integration ───────────────────────────────────────────────────

describe("debateGraph (mocked agents)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCitations.mockReturnValue({
      claude: [{ url: "https://sight-and-sound.com/oppenheimer", summary: "Craft review" }],
      gpt: [{ url: "https://goldderby.com/oppenheimer-odds", summary: "Precursor data" }],
      gemini: [{ url: "https://rottentomatoes.com/oppenheimer", summary: "Audience score" }],
    });
    mockInvoke
      .mockResolvedValueOnce({ messages: [new AIMessage(MOCK_CLAUDE_TEXT)] })
      .mockResolvedValueOnce({ messages: [new AIMessage(MOCK_GPT_TEXT)] })
      .mockResolvedValueOnce({ messages: [new AIMessage(MOCK_GEMINI_TEXT)] })
      .mockResolvedValueOnce({ messages: [new AIMessage(MOCK_ODDSMAKER_TEXT)] });
  });

  it("calls each agent exactly once", async () => {
    await debateGraph.invoke({ nominees: NOMINEES });
    expect(mockInvoke).toHaveBeenCalledTimes(4);
  });

  it("populates all three agent arguments in final state", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    expect(state.arguments.claude.text).toContain("Oppenheimer");
    expect(state.arguments.gpt.text).toContain("precursors");
    expect(state.arguments.gemini.text).toContain("audience score");
  });

  it("extracts confidence scores for all agents", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    expect(state.arguments.claude.score).toBe(9);
    expect(state.arguments.gpt.score).toBe(7);
    expect(state.arguments.gemini.score).toBe(8);
  });

  it("attaches citations from getCitations() to each agent", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    expect(state.arguments.claude.sources).toContain("https://sight-and-sound.com/oppenheimer");
    expect(state.arguments.gpt.sources).toContain("https://goldderby.com/oppenheimer-odds");
    expect(state.arguments.gemini.sources).toContain("https://rottentomatoes.com/oppenheimer");
  });

  it("accumulates unverified claims across agents", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    expect(state.unverified_claims).toContain("Poor Things won the Palme d'Or");
    expect(state.unverified_claims).toContain("Anatomy of a Fall was poorly received by US critics");
    // gemini response has no UNVERIFIED lines
    expect(state.unverified_claims).toHaveLength(2);
  });

  it("produces odds that sum to 1.0", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    const total = Object.values(state.odds).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1.0);
  });

  it("assigns the highest probability to Oppenheimer", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    const winner = Object.entries(state.odds).sort(([, a], [, b]) => b - a)[0][0];
    expect(winner).toBe("Oppenheimer");
  });

  it("collects one final message per agent (4 total)", async () => {
    const state = await debateGraph.invoke({ nominees: NOMINEES });
    expect(state.messages).toHaveLength(4);
  });

  it("passes prior arguments to each subsequent agent's user message", async () => {
    await debateGraph.invoke({ nominees: NOMINEES });
    const calls = mockInvoke.mock.calls;

    // gptAgent (2nd call) should see claude's argument in the user message
    const gptUserMsg = calls[1][0].messages[0].content as string;
    expect(gptUserMsg).toContain("THE CINEPHILE");

    // geminiAgent (3rd call) should see both claude and gpt
    const geminiUserMsg = calls[2][0].messages[0].content as string;
    expect(geminiUserMsg).toContain("THE CINEPHILE");
    expect(geminiUserMsg).toContain("THE CONTRARIAN");

    // claudeAgent (1st call) should see no prior arguments
    const claudeUserMsg = calls[0][0].messages[0].content as string;
    expect(claudeUserMsg).not.toContain("Prior arguments");
  });
});
