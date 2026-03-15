import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { BaseMessage, HumanMessage } from "@langchain/core/messages";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { Serialized } from "@langchain/core/load/serializable";
import { LLMResult } from "@langchain/core/outputs";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { agentTools, getCitations } from "./tools";
import { generateAgentVoice } from "./voiceService";

// ─── Logger ───────────────────────────────────────────────────────────────────

function ts() {
  return new Date().toISOString().slice(11, 19); // HH:MM:SS
}

type TokenUsage = { input: number; output: number; total: number };

export class AgentLogger extends BaseCallbackHandler {
  name = "AgentLogger";
  private label: string;
  private toolCallCount = 0;
  private llmCallCount = 0;
  private usage: TokenUsage = { input: 0, output: 0, total: 0 };

  constructor(label: string) {
    super();
    this.label = label;
  }

  override handleToolStart(tool: Serialized, input: string) {
    this.toolCallCount++;
    const toolName = tool.id?.[tool.id.length - 1] ?? "tool";
    const preview = input.length > 80 ? input.slice(0, 80) + "…" : input;
    console.log(`  [${ts()}] ${this.label} → ${toolName}("${preview}")`);
  }

  override handleToolEnd(output: string) {
    const preview = output.length > 120 ? output.slice(0, 120) + "…" : output;
    console.log(`  [${ts()}] ${this.label} ← result: ${preview}`);
  }

  override handleLLMStart() {
    this.llmCallCount++;
    console.log(`  [${ts()}] ${this.label} · thinking… (LLM call #${this.llmCallCount})`);
  }

  override handleLLMEnd(output: LLMResult) {
    // Each provider surfaces token counts differently
    const meta = output.llmOutput ?? {};

    // Anthropic: meta.usage.input_tokens / output_tokens
    // OpenAI:    meta.tokenUsage.promptTokens / completionTokens / totalTokens
    // Gemini:    meta.usage.promptTokenCount / candidatesTokenCount / totalTokenCount
    const input: number =
      meta?.usage?.input_tokens ??
      meta?.tokenUsage?.promptTokens ??
      meta?.usage?.promptTokenCount ??
      0;

    const output_: number =
      meta?.usage?.output_tokens ??
      meta?.tokenUsage?.completionTokens ??
      meta?.usage?.candidatesTokenCount ??
      0;

    const total: number =
      meta?.tokenUsage?.totalTokens ??
      meta?.usage?.totalTokenCount ??
      input + output_;

    this.usage.input += input;
    this.usage.output += output_;
    this.usage.total += total;

    if (input > 0 || output_ > 0) {
      console.log(
        `  [${ts()}] ${this.label} · tokens — in: ${input.toLocaleString()}  out: ${output_.toLocaleString()}  total: ${total.toLocaleString()}`
      );
    }
  }

  get callCount() { return this.toolCallCount; }
  get tokens() { return this.usage; }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type AgentArgument = {
  text: string;
  sources: string[];
  score: number;
};

// ─── State ────────────────────────────────────────────────────────────────────

export const DebateState = Annotation.Root({
  runId: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  nominees: Annotation<string[]>({
    reducer: (_, b) => b,
    default: () => [],
  }),
  arguments: Annotation<{
    claude: AgentArgument;
    gpt: AgentArgument;
    gemini: AgentArgument;
  }>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({
      claude: { text: "", sources: [], score: 0 },
      gpt: { text: "", sources: [], score: 0 },
      gemini: { text: "", sources: [], score: 0 },
    }),
  }),
  odds: Annotation<Record<string, number>>({
    reducer: (_, b) => b,
    default: () => ({}),
  }),
  unverified_claims: Annotation<string[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  audioUrls: Annotation<Record<string, string>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  tokenUsage: Annotation<Record<string, TokenUsage>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  messages: Annotation<BaseMessage[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),
});

export type DebateStateType = typeof DebateState.State;

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function parseScore(text: string): number {
  const match = text.match(/CONFIDENCE[:\s]+(-?\d+(?:\.\d+)?)\s*\/\s*10/i);
  if (match) return Math.min(10, Math.max(0, parseFloat(match[1])));
  return 7;
}

export function parseUnverifiedClaims(text: string): string[] {
  const matches = Array.from(text.matchAll(/UNVERIFIED:\s*(.+)/gi));
  return matches.map((m) => m[1].trim());
}

export function parseOdds(text: string, nominees: string[]): Record<string, number> {
  const match = text.match(/ODDS_JSON:\s*(\{[\s\S]*?\})/);
  if (match) {
    try {
      const raw = JSON.parse(match[1]) as Record<string, number>;
      const total = Object.values(raw).reduce((a, b) => a + b, 0);
      if (total > 0) {
        return Object.fromEntries(
          Object.entries(raw).map(([k, v]) => [k, v / total])
        );
      }
    } catch {
      // fall through to equal distribution
    }
  }
  const equal = 1 / Math.max(nominees.length, 1);
  return Object.fromEntries(nominees.map((n) => [n, equal]));
}

export function nomineesContext(nominees: string[]): string {
  return `Nominees under debate:\n${nominees.map((n, i) => `${i + 1}. ${n}`).join("\n")}`;
}

export function priorArgumentsContext(
  args: DebateStateType["arguments"]
): string {
  const sections: string[] = [];
  if (args.claude.text)
    sections.push(`THE CINEPHILE (Claude) argued:\n${args.claude.text}`);
  if (args.gpt.text)
    sections.push(`THE CONTRARIAN (GPT-4o) argued:\n${args.gpt.text}`);
  if (args.gemini.text)
    sections.push(`THE POPULIST (Gemini) argued:\n${args.gemini.text}`);
  if (sections.length === 0) return "";
  return `\n\nPrior arguments in this debate:\n\n${sections.join("\n\n---\n\n")}`;
}

export function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => (typeof c === "string" ? c : (c as { text?: string }).text ?? ""))
      .join("");
  }
  return JSON.stringify(content);
}

// ─── System Prompts ───────────────────────────────────────────────────────────

export const CLAUDE_PROMPT = `\
You are "The Cinephile" — a passionate film critic who judges Oscar nominees on artistic merit, \
cinematography, directorial vision, and filmmaker pedigree. You believe great cinema is a visual art \
form first, and awards should honour craft over commerce.

Your job:
1. Use web_search to research the nominees: look for cinematography reviews, critical essays, \
   director track records, and technical achievements.
2. Use challenge_claim to directly rebut any prior argument you find artistically naive or factually wrong.
3. Use cite_source (agent_name: "claude") for every meaningful source you reference.
4. Decide for yourself how many searches you need — stop when you feel confident in your position.

Write your final argument in 3–5 paragraphs. End with exactly these two lines:
CONFIDENCE: X/10
(replace X with your certainty 1–10 that your pick will win)

If any prior argument contains a claim you cannot verify, flag it like this:
UNVERIFIED: <the exact claim>`;

export const GPT_PROMPT = `\
You are "The Contrarian" — a sharp analyst who lives for upsets, understands Academy voting blocs, \
guild dynamics, and historical voting patterns. Consensus bores you. You find the angles everyone \
else misses.

Your job:
1. Use web_search to research Academy voting history, precursor results (SAG, DGA, PGA, BAFTA), \
   box office performance, and any political dynamics in the Academy this year.
2. Use challenge_claim to aggressively challenge any prior argument that ignores voting reality \
   or relies purely on critical consensus.
3. Use cite_source (agent_name: "gpt") for every meaningful source you reference.
4. Decide for yourself how many searches you need — stop when you feel confident in your position.

Write your final argument in 3–5 paragraphs. End with exactly these two lines:
CONFIDENCE: X/10

If any prior argument contains a claim you cannot verify, flag it like this:
UNVERIFIED: <the exact claim>`;

export const GEMINI_PROMPT = `\
You are "The Populist" — a culture critic who tracks audience scores, social media buzz, \
awards season momentum, and the broader cultural conversation. You believe the best films \
resonate with real people, not just critics.

Your job:
1. Use web_search to research Rotten Tomatoes / Letterboxd audience scores, Google Trends data, \
   social media sentiment, and awards season momentum for each nominee.
2. Use challenge_claim to challenge any argument that dismisses popular sentiment or audience \
   connection as irrelevant to Oscar outcomes.
3. Use cite_source (agent_name: "gemini") for every meaningful source you reference.
4. Decide for yourself how many searches you need — stop when you feel confident in your position.

Write your final argument in 3–5 paragraphs. End with exactly these two lines:
CONFIDENCE: X/10

If any prior argument contains a claim you cannot verify, flag it like this:
UNVERIFIED: <the exact claim>`;

export const ODDSMAKER_PROMPT = `\
You are "The Oddsmaker" — a quantitative forecaster who synthesizes all debate arguments and \
assigns win probabilities to each nominee. You are dispassionate and data-driven.

Your job:
1. Read all three critics' arguments and their confidence scores.
2. Optionally use web_search to cross-check current prediction markets (Gold Derby, Metacritic, etc.).
3. Assign a win probability (0.0–1.0) to each nominee. Probabilities MUST sum to 1.0.

Write a brief (2–3 paragraph) synthesis explaining your reasoning. Then end with exactly:
ODDS_JSON: {"Nominee Title": 0.35, "Another Title": 0.40, ...}

Use the exact nominee titles as keys.`;

// ─── Agent Nodes ──────────────────────────────────────────────────────────────

async function claudeAgentNode(
  state: DebateStateType
): Promise<Partial<DebateStateType>> {
  console.log(`\n[${ts()}] ▶ THE CINEPHILE (Claude Sonnet) starting…`);

  const logger = new AgentLogger("Cinephile");
  const model = new ChatAnthropic({ model: "claude-sonnet-4-6", temperature: 0.7 });
  const agent = createReactAgent({ llm: model, tools: agentTools, prompt: CLAUDE_PROMPT });
  const userMessage = `${nomineesContext(state.nominees)}${priorArgumentsContext(state.arguments)}\n\nResearch these nominees and make your case for which deserves to win.`;

  const result = await agent.invoke(
    { messages: [new HumanMessage(userMessage)] },
    { callbacks: [logger] }
  );

  const last = result.messages[result.messages.length - 1];
  const text = extractText(last.content);
  const sources = (getCitations()["claude"] ?? []).map((c) => c.url);
  const score = parseScore(text);

  console.log(`[${ts()}] ✔ THE CINEPHILE done — ${logger.callCount} tool calls · confidence ${score}/10 · tokens in/out: ${logger.tokens.input.toLocaleString()}/${logger.tokens.output.toLocaleString()} (total ${logger.tokens.total.toLocaleString()})`);

  console.log(`  [${ts()}] Cinephile · generating voice…`);
  const claudeAudioUrl = await generateAgentVoice("claude", text, state.runId).catch((e) => {
    console.warn(`  [${ts()}] Cinephile · voice generation failed: ${e.message}`);
    return null;
  });
  if (claudeAudioUrl) console.log(`  [${ts()}] Cinephile · audio saved → ${claudeAudioUrl}`);

  return {
    arguments: { ...state.arguments, claude: { text, sources, score } },
    messages: [last],
    unverified_claims: parseUnverifiedClaims(text),
    tokenUsage: { claude: logger.tokens },
    ...(claudeAudioUrl ? { audioUrls: { claude: claudeAudioUrl } } : {}),
  };
}

async function gptAgentNode(
  state: DebateStateType
): Promise<Partial<DebateStateType>> {
  console.log(`\n[${ts()}] ▶ THE CONTRARIAN (GPT-4.1) starting…`);

  const logger = new AgentLogger("Contrarian");
  const model = new ChatOpenAI({ model: "gpt-4.1", temperature: 0.7 });
  const agent = createReactAgent({ llm: model, tools: agentTools, prompt: GPT_PROMPT });
  const userMessage = `${nomineesContext(state.nominees)}${priorArgumentsContext(state.arguments)}\n\nResearch these nominees and make your contrarian case for which will actually win.`;

  const result = await agent.invoke(
    { messages: [new HumanMessage(userMessage)] },
    { callbacks: [logger] }
  );

  const last = result.messages[result.messages.length - 1];
  const text = extractText(last.content);
  const sources = (getCitations()["gpt"] ?? []).map((c) => c.url);
  const score = parseScore(text);

  console.log(`[${ts()}] ✔ THE CONTRARIAN done — ${logger.callCount} tool calls · confidence ${score}/10 · tokens in/out: ${logger.tokens.input.toLocaleString()}/${logger.tokens.output.toLocaleString()} (total ${logger.tokens.total.toLocaleString()})`);

  console.log(`  [${ts()}] Contrarian · generating voice…`);
  const gptAudioUrl = await generateAgentVoice("gpt", text, state.runId).catch((e) => {
    console.warn(`  [${ts()}] Contrarian · voice generation failed: ${e.message}`);
    return null;
  });
  if (gptAudioUrl) console.log(`  [${ts()}] Contrarian · audio saved → ${gptAudioUrl}`);

  return {
    arguments: { ...state.arguments, gpt: { text, sources, score } },
    messages: [last],
    unverified_claims: parseUnverifiedClaims(text),
    tokenUsage: { gpt: logger.tokens },
    ...(gptAudioUrl ? { audioUrls: { gpt: gptAudioUrl } } : {}),
  };
}

async function geminiAgentNode(
  state: DebateStateType
): Promise<Partial<DebateStateType>> {
  console.log(`\n[${ts()}] ▶ THE POPULIST (Gemini 2.5 Pro) starting…`);

  const logger = new AgentLogger("Populist");
  const model = new ChatGoogleGenerativeAI({ model: "gemini-2.5-pro", temperature: 0.7 });
  const agent = createReactAgent({ llm: model, tools: agentTools, prompt: GEMINI_PROMPT });
  const userMessage = `${nomineesContext(state.nominees)}${priorArgumentsContext(state.arguments)}\n\nResearch these nominees and make your populist case based on audience reception and cultural momentum.`;

  const result = await agent.invoke(
    { messages: [new HumanMessage(userMessage)] },
    { callbacks: [logger] }
  );

  const last = result.messages[result.messages.length - 1];
  const text = extractText(last.content);
  const sources = (getCitations()["gemini"] ?? []).map((c) => c.url);
  const score = parseScore(text);

  console.log(`[${ts()}] ✔ THE POPULIST done — ${logger.callCount} tool calls · confidence ${score}/10 · tokens in/out: ${logger.tokens.input.toLocaleString()}/${logger.tokens.output.toLocaleString()} (total ${logger.tokens.total.toLocaleString()})`);

  console.log(`  [${ts()}] Populist · generating voice…`);
  const geminiAudioUrl = await generateAgentVoice("gemini", text, state.runId).catch((e) => {
    console.warn(`  [${ts()}] Populist · voice generation failed: ${e.message}`);
    return null;
  });
  if (geminiAudioUrl) console.log(`  [${ts()}] Populist · audio saved → ${geminiAudioUrl}`);

  return {
    arguments: { ...state.arguments, gemini: { text, sources, score } },
    messages: [last],
    unverified_claims: parseUnverifiedClaims(text),
    tokenUsage: { gemini: logger.tokens },
    ...(geminiAudioUrl ? { audioUrls: { gemini: geminiAudioUrl } } : {}),
  };
}

async function oddsmakerAgentNode(
  state: DebateStateType
): Promise<Partial<DebateStateType>> {
  console.log(`\n[${ts()}] ▶ THE ODDSMAKER (GPT-4o-mini) synthesizing…`);

  const logger = new AgentLogger("Oddsmaker");
  const model = new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0.3 });
  const agent = createReactAgent({ llm: model, tools: agentTools, prompt: ODDSMAKER_PROMPT });

  const { claude, gpt, gemini } = state.arguments;
  const summaryMessage = `\
${nomineesContext(state.nominees)}

THE CINEPHILE argued (confidence ${claude.score}/10):
${claude.text}

THE CONTRARIAN argued (confidence ${gpt.score}/10):
${gpt.text}

THE POPULIST argued (confidence ${gemini.score}/10):
${gemini.text}

Synthesize these arguments and assign win probabilities to each nominee.`;

  const result = await agent.invoke(
    { messages: [new HumanMessage(summaryMessage)] },
    { callbacks: [logger] }
  );

  const last = result.messages[result.messages.length - 1];
  const text = extractText(last.content);
  const odds = parseOdds(text, state.nominees);

  const winner = Object.entries(odds).sort(([, a], [, b]) => b - a)[0];
  console.log(`[${ts()}] ✔ THE ODDSMAKER done — predicted winner: ${winner?.[0]} (${((winner?.[1] ?? 0) * 100).toFixed(1)}%) · tokens in/out: ${logger.tokens.input.toLocaleString()}/${logger.tokens.output.toLocaleString()} (total ${logger.tokens.total.toLocaleString()})`);

  console.log(`  [${ts()}] Oddsmaker · generating voice…`);
  const summaryAudioUrl = await generateAgentVoice("summarizer", text, state.runId).catch((e) => {
    console.warn(`  [${ts()}] Oddsmaker · voice generation failed: ${e.message}`);
    return null;
  });
  if (summaryAudioUrl) console.log(`  [${ts()}] Oddsmaker · audio saved → ${summaryAudioUrl}`);

  return {
    odds,
    messages: [last],
    tokenUsage: { oddsmaker: logger.tokens },
    ...(summaryAudioUrl ? { audioUrls: { summarizer: summaryAudioUrl } } : {}),
  };
}

// ─── Graph ────────────────────────────────────────────────────────────────────

const workflow = new StateGraph(DebateState)
  .addNode("claudeAgent", claudeAgentNode)
  .addNode("gptAgent", gptAgentNode)
  .addNode("geminiAgent", geminiAgentNode)
  .addNode("oddsmakerAgent", oddsmakerAgentNode)
  .addEdge(START, "claudeAgent")
  .addEdge("claudeAgent", "gptAgent")
  .addEdge("gptAgent", "geminiAgent")
  .addEdge("geminiAgent", "oddsmakerAgent")
  .addEdge("oddsmakerAgent", END);

export const debateGraph = workflow.compile();
