import { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { HumanMessage } from "@langchain/core/messages";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { Serialized } from "@langchain/core/load/serializable";
import { LLMResult } from "@langchain/core/outputs";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { getNominees } from "@/data/nominees";
import { agentTools, getCitations } from "@/lib/tools";
import { generateAgentVoice } from "@/lib/voiceService";
import {
  parseScore,
  parseUnverifiedClaims,
  parseOdds,
  nomineesContext,
  extractText,
  CLAUDE_PROMPT,
  GPT_PROMPT,
  GEMINI_PROMPT,
  ODDSMAKER_PROMPT,
} from "@/lib/debateGraph";
import type { AgentArgument } from "@/lib/debateGraph";

export const runtime = "nodejs";
export const maxDuration = 300;

// ─── Types ────────────────────────────────────────────────────────────────────

type TokenUsage = { input: number; output: number; total: number };
type SendFn = (event: string, data: object) => void;
type AgentKey = "claude" | "gpt" | "gemini";

// ─── SSE-aware callback ───────────────────────────────────────────────────────

class SseLogger extends BaseCallbackHandler {
  name = "SseLogger";
  private usage: TokenUsage = { input: 0, output: 0, total: 0 };

  constructor(private send: SendFn, private agentKey: string) {
    super();
  }

  override handleToolStart(tool: Serialized, input: string) {
    const toolName = tool.id?.[tool.id.length - 1] ?? "tool";
    this.send("tool_call", {
      agent: this.agentKey,
      tool: toolName,
      input: input.slice(0, 300),
    });
  }

  override handleLLMEnd(output: LLMResult) {
    const meta = output.llmOutput ?? {};
    const inp: number =
      meta?.usage?.input_tokens ??
      meta?.tokenUsage?.promptTokens ??
      meta?.usage?.promptTokenCount ??
      0;
    const out: number =
      meta?.usage?.output_tokens ??
      meta?.tokenUsage?.completionTokens ??
      meta?.usage?.candidatesTokenCount ??
      0;
    const total: number =
      meta?.tokenUsage?.totalTokens ??
      meta?.usage?.totalTokenCount ??
      inp + out;
    this.usage.input += inp;
    this.usage.output += out;
    this.usage.total += total;
  }

  get tokens() { return this.usage; }
}

// ─── Run a single critic agent ────────────────────────────────────────────────

async function runCritic(
  key: AgentKey,
  model: InstanceType<typeof ChatAnthropic> | InstanceType<typeof ChatOpenAI> | InstanceType<typeof ChatGoogleGenerativeAI>,
  prompt: string,
  userMsg: string,
  runId: string,
  send: SendFn,
): Promise<{ key: AgentKey; arg: AgentArgument; tokens: TokenUsage; unverified: string[] }> {
  const logger = new SseLogger(send, key);
  const agent = createReactAgent({ llm: model as Parameters<typeof createReactAgent>[0]["llm"], tools: agentTools, prompt });

  const result = await agent.invoke(
    { messages: [new HumanMessage(userMsg)] },
    { callbacks: [logger] },
  );

  const text = extractText(result.messages.at(-1)?.content);
  const sources = (getCitations()[key] ?? []).map((c) => c.url);
  const score = parseScore(text);
  const unverified = parseUnverifiedClaims(text);

  const audioUrl = await generateAgentVoice(key, text, runId).catch(() => null);
  send("agent_done", { agent: key, score, sources, audioUrl, text });
  if (audioUrl) send("audio", { agent: key, url: audioUrl });

  return { key, arg: { text, sources, score }, tokens: logger.tokens, unverified };
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const year: number = body.year ?? 2026;
  const category: string = body.category ?? "Best Picture";

  let nominees: string[];
  try {
    nominees = getNominees(year, category);
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const runId = randomUUID();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;

      function send(event: string, data: object) {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      }

      // Heartbeat — keeps the SSE connection alive while agents are thinking
      const heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(`: ping\n\n`));
      }, 15_000);

      const allUnverified: string[] = [];
      const allTokenUsage: Record<string, TokenUsage> = {};

      try {
        const nomineeCtx = nomineesContext(nominees);

        // ── Phase 1: all 3 critics research in parallel ───────────────────────
        send("agent_start", { agent: "claude" });
        send("agent_start", { agent: "gpt" });
        send("agent_start", { agent: "gemini" });

        const results = await Promise.all([
          runCritic(
            "claude",
            new ChatAnthropic({ model: "claude-sonnet-4-6", temperature: 0.7 }),
            CLAUDE_PROMPT,
            `${nomineeCtx}\n\nResearch these nominees and make your case for which deserves to win.`,
            runId,
            send,
          ),
          runCritic(
            "gpt",
            new ChatOpenAI({ model: "gpt-4.1", temperature: 0.7 }),
            GPT_PROMPT,
            `${nomineeCtx}\n\nResearch these nominees and make your contrarian case for which will actually win.`,
            runId,
            send,
          ),
          runCritic(
            "gemini",
            new ChatGoogleGenerativeAI({ model: "gemini-2.5-pro", temperature: 0.7 }),
            GEMINI_PROMPT,
            `${nomineeCtx}\n\nResearch these nominees and make your populist case based on audience reception and cultural momentum.`,
            runId,
            send,
          ),
        ]);

        const args = Object.fromEntries(results.map((r) => [r.key, r.arg])) as Record<AgentKey, AgentArgument>;
        results.forEach((r) => {
          allUnverified.push(...r.unverified);
          allTokenUsage[r.key] = r.tokens;
        });

        // ── Phase 2: oddsmaker synthesizes all 3 arguments ───────────────────
        send("oddsmaker_start", {});
        {
          const logger = new SseLogger(send, "oddsmaker");
          const model = new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0.3 });
          const agent = createReactAgent({ llm: model, tools: agentTools, prompt: ODDSMAKER_PROMPT });

          const summaryMsg = `\
${nomineeCtx}

THE CINEPHILE argued (confidence ${args.claude.score}/10):
${args.claude.text}

THE CONTRARIAN argued (confidence ${args.gpt.score}/10):
${args.gpt.text}

THE POPULIST argued (confidence ${args.gemini.score}/10):
${args.gemini.text}

Synthesize these arguments and assign win probabilities to each nominee.`;

          const result = await agent.invoke(
            { messages: [new HumanMessage(summaryMsg)] },
            { callbacks: [logger] },
          );
          const text = extractText(result.messages.at(-1)?.content);
          const odds = parseOdds(text, nominees);
          allTokenUsage.oddsmaker = logger.tokens;

          send("odds", odds);
          const audioUrl = await generateAgentVoice("summarizer", text, runId).catch(() => null);
          if (audioUrl) send("audio", { agent: "summarizer", url: audioUrl });
        }

        send("report", { unverifiedClaims: allUnverified, tokenUsage: allTokenUsage });
      } catch (err) {
        send("error", { message: (err as Error).message });
      } finally {
        clearInterval(heartbeat);
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}
