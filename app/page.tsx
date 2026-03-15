"use client";

import { useReducer, useEffect, useRef, useCallback, useState } from "react";
import { listCategories } from "@/data/nominees";

// ─── Types ────────────────────────────────────────────────────────────────────

type AgentKey = "claude" | "gpt" | "gemini";
type AgentStatus = "waiting" | "thinking" | "searching" | "arguing" | "done";
type Phase = "idle" | "running" | "complete" | "error";

type ToolEvent = { tool: string; input: string };

type AgentUIState = {
  status: AgentStatus;
  text: string;
  toolCalls: ToolEvent[];
  score: number;
  sources: string[];
};

type DebateUIState = {
  phase: Phase;
  activeAgent: AgentKey | "oddsmaker" | null;
  agents: Record<AgentKey, AgentUIState>;
  odds: Record<string, number>;
  audioUrl: string | null;
  error: string | null;
};

type Action =
  | { type: "START" }
  | { type: "RESET" }
  | { type: "agent_start"; agent: AgentKey }
  | { type: "tool_call"; agent: AgentKey; tool: string; input: string }
  | { type: "agent_chunk"; agent: AgentKey; chunk: string }
  | { type: "agent_done"; agent: AgentKey; score: number; sources: string[] }
  | { type: "oddsmaker_start" }
  | { type: "odds"; odds: Record<string, number> }
  | { type: "audio"; url: string }
  | { type: "error"; message: string };

// ─── Agent config ─────────────────────────────────────────────────────────────

const AGENTS: Record<
  AgentKey,
  {
    label: string;
    model: string;
    emoji: string;
    waveColor: string;
    cardBg: string;
    border: string;
    textAccent: string;
    ring: string;
  }
> = {
  claude: {
    label: "The Cinephile",
    model: "Claude Sonnet 4.6",
    emoji: "🎬",
    waveColor: "#60a5fa",
    cardBg: "bg-blue-950/50",
    border: "border-blue-800",
    textAccent: "text-blue-400",
    ring: "ring-blue-500",
  },
  gpt: {
    label: "The Contrarian",
    model: "GPT-4.1",
    emoji: "🎲",
    waveColor: "#4ade80",
    cardBg: "bg-green-950/50",
    border: "border-green-800",
    textAccent: "text-green-400",
    ring: "ring-green-500",
  },
  gemini: {
    label: "The Populist",
    model: "Gemini 2.5 Pro",
    emoji: "📣",
    waveColor: "#fbbf24",
    cardBg: "bg-amber-950/50",
    border: "border-amber-800",
    textAccent: "text-amber-400",
    ring: "ring-amber-500",
  },
};

// ─── Reducer ──────────────────────────────────────────────────────────────────

const defaultAgent: AgentUIState = {
  status: "waiting",
  text: "",
  toolCalls: [],
  score: 0,
  sources: [],
};

const initialState: DebateUIState = {
  phase: "idle",
  activeAgent: null,
  agents: {
    claude: { ...defaultAgent },
    gpt: { ...defaultAgent },
    gemini: { ...defaultAgent },
  },
  odds: {},
  audioUrl: null,
  error: null,
};

function reducer(state: DebateUIState, action: Action): DebateUIState {
  switch (action.type) {
    case "START":
      return {
        ...initialState,
        phase: "running",
        agents: {
          claude: { ...defaultAgent },
          gpt: { ...defaultAgent },
          gemini: { ...defaultAgent },
        },
      };
    case "RESET":
      return initialState;
    case "agent_start":
      return {
        ...state,
        activeAgent: action.agent,
        agents: {
          ...state.agents,
          [action.agent]: { ...state.agents[action.agent], status: "thinking" },
        },
      };
    case "tool_call": {
      const isSearch =
        action.tool === "web_search" || action.tool === "challenge_claim";
      return {
        ...state,
        agents: {
          ...state.agents,
          [action.agent]: {
            ...state.agents[action.agent],
            status: isSearch ? "searching" : state.agents[action.agent].status,
            toolCalls: [
              ...state.agents[action.agent].toolCalls,
              { tool: action.tool, input: action.input },
            ],
          },
        },
      };
    }
    case "agent_chunk":
      return {
        ...state,
        agents: {
          ...state.agents,
          [action.agent]: {
            ...state.agents[action.agent],
            status: "arguing",
            text: state.agents[action.agent].text + action.chunk,
          },
        },
      };
    case "agent_done":
      return {
        ...state,
        agents: {
          ...state.agents,
          [action.agent]: {
            ...state.agents[action.agent],
            status: "done",
            score: action.score,
            sources: action.sources,
          },
        },
      };
    case "oddsmaker_start":
      return { ...state, activeAgent: "oddsmaker" };
    case "odds":
      return {
        ...state,
        odds: action.odds,
        phase: "complete",
        activeAgent: null,
      };
    case "audio":
      return { ...state, audioUrl: action.url };
    case "error":
      return { ...state, phase: "error", error: action.message };
    default:
      return state;
  }
}

// ─── WaveformBars ─────────────────────────────────────────────────────────────

function WaveformBars({ active, color }: { active: boolean; color: string }) {
  const delays = ["0ms", "120ms", "240ms", "360ms", "240ms"];
  return (
    <div className="flex items-end gap-[3px] h-6">
      {delays.map((delay, i) => (
        <div
          key={i}
          className={active ? "animate-wave rounded-sm" : "rounded-sm"}
          style={{
            width: "3px",
            height: active ? "20px" : "4px",
            backgroundColor: active ? color : "#374151",
            animationDelay: delay,
            transformOrigin: "bottom",
          }}
        />
      ))}
    </div>
  );
}

// ─── StatusBadge ──────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<AgentStatus, string> = {
  waiting: "bg-gray-800 text-gray-600",
  thinking: "bg-indigo-900/60 text-indigo-300 animate-pulse",
  searching: "bg-purple-900/60 text-purple-300 animate-pulse",
  arguing: "bg-emerald-900/60 text-emerald-300",
  done: "bg-gray-800/80 text-gray-400",
};

function StatusBadge({ status }: { status: AgentStatus }) {
  return (
    <span
      className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

// ─── AgentCard ────────────────────────────────────────────────────────────────

function AgentCard({
  agentKey,
  agentState,
  isActive,
}: {
  agentKey: AgentKey;
  agentState: AgentUIState;
  isActive: boolean;
}) {
  const cfg = AGENTS[agentKey];
  return (
    <div
      className={`rounded-xl border p-4 ${cfg.cardBg} ${cfg.border} transition-all duration-300 ${
        isActive ? `ring-2 ${cfg.ring} shadow-lg` : ""
      }`}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="text-3xl mb-1">{cfg.emoji}</div>
          <div className={`text-sm font-semibold ${cfg.textAccent}`}>
            {cfg.label}
          </div>
          <div className="text-[11px] text-gray-500 font-mono mt-0.5">
            {cfg.model}
          </div>
        </div>
        <StatusBadge status={agentState.status} />
      </div>

      <WaveformBars
        active={
          isActive &&
          (agentState.status === "thinking" ||
            agentState.status === "arguing")
        }
        color={cfg.waveColor}
      />

      {agentState.status === "done" && agentState.score > 0 && (
        <div className="mt-2 text-xs text-gray-500">
          Confidence:{" "}
          <span className={`font-semibold ${cfg.textAccent}`}>
            {agentState.score}/10
          </span>
        </div>
      )}
    </div>
  );
}

// ─── ToolChip ─────────────────────────────────────────────────────────────────

function ToolChip({ tool, input }: { tool: string; input: string }) {
  const preview = input.length > 70 ? input.slice(0, 70) + "…" : input;
  const icon =
    tool === "web_search" ? "🔍" : tool === "challenge_claim" ? "⚡" : "📎";
  const label =
    tool === "web_search"
      ? `Searched: "${preview}"`
      : tool === "challenge_claim"
      ? `Challenged: "${preview}"`
      : `Cited: ${preview}`;
  return (
    <div className="animate-fade-in flex items-center gap-1.5 text-[11px] text-gray-500 bg-gray-800/60 border border-gray-700/50 px-2.5 py-1 rounded-full w-full min-w-0">
      <span className="shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </div>
  );
}

// ─── TranscriptPanel ──────────────────────────────────────────────────────────

function TranscriptPanel({
  agentKey,
  agentState,
}: {
  agentKey: AgentKey;
  agentState: AgentUIState;
}) {
  void agentKey;
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [agentState.text, agentState.toolCalls.length]);

  if (agentState.status === "waiting") {
    return (
      <div className="text-gray-700 text-xs text-center py-6 border border-dashed border-gray-800 rounded-xl">
        Waiting…
      </div>
    );
  }

  return (
    <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
      {agentState.toolCalls.map((tc, i) => (
        <ToolChip key={i} tool={tc.tool} input={tc.input} />
      ))}

      {agentState.text && (
        <div className="animate-fade-in text-[12px] text-gray-300 leading-relaxed whitespace-pre-wrap bg-gray-900/60 rounded-xl p-3 border border-gray-800">
          {agentState.text}
        </div>
      )}

      {agentState.status === "done" && agentState.sources.length > 0 && (
        <div className="animate-fade-in space-y-1 pt-1">
          {agentState.sources.map((url, i) => (
            <a
              key={i}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-[11px] text-gray-600 hover:text-gray-400 transition-colors min-w-0"
            >
              <span className="shrink-0">🔗</span>
              <span className="truncate">{url}</span>
            </a>
          ))}
        </div>
      )}

      <div ref={endRef} />
    </div>
  );
}

// ─── OddsChart ────────────────────────────────────────────────────────────────

function OddsChart({ odds }: { odds: Record<string, number> }) {
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    if (Object.keys(odds).length > 0) {
      const t = setTimeout(() => setAnimated(true), 80);
      return () => clearTimeout(t);
    }
  }, [odds]);

  const sorted = Object.entries(odds).sort(([, a], [, b]) => b - a);
  const winner = sorted[0]?.[0];

  return (
    <div className="space-y-3">
      {sorted.map(([nominee, prob]) => {
        const isWinner = nominee === winner;
        return (
          <div key={nominee} className="animate-fade-in">
            <div className="flex justify-between items-center mb-1">
              <span
                className={`text-sm ${
                  isWinner ? "text-yellow-400 font-semibold" : "text-gray-400"
                }`}
              >
                {isWinner && "🏆 "}
                {nominee}
              </span>
              <span className="text-gray-500 font-mono text-xs tabular-nums">
                {(prob * 100).toFixed(1)}%
              </span>
            </div>
            <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-1000 ease-out ${
                  isWinner ? "bg-yellow-500" : "bg-gray-600"
                }`}
                style={{ width: animated ? `${prob * 100}%` : "0%" }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Page() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [category, setCategory] = useState("Best Picture");
  const audioRef = useRef<HTMLAudioElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const categories = listCategories(2026);

  // Auto-play ElevenLabs audio when URL arrives
  useEffect(() => {
    if (state.audioUrl && audioRef.current) {
      audioRef.current.src = state.audioUrl;
      audioRef.current.play().catch(console.error);
    }
  }, [state.audioUrl]);

  const startDebate = useCallback(async () => {
    dispatch({ type: "START" });
    abortRef.current?.abort();
    abortRef.current = new AbortController();

    try {
      const response = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: 2026, category }),
        signal: abortRef.current.signal,
      });

      if (!response.ok) throw new Error(`API error: HTTP ${response.status}`);
      if (!response.body) throw new Error("No response body from /api/debate");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          if (!block.trim()) continue;

          let eventType = "message";
          let dataStr = "";

          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim();
            else if (line.startsWith("data: "))
              dataStr = line.slice(6).trim();
          }

          if (!dataStr) continue;

          try {
            const data = JSON.parse(dataStr);
            switch (eventType) {
              case "agent_start":
                dispatch({ type: "agent_start", agent: data.agent });
                break;
              case "tool_call":
                dispatch({
                  type: "tool_call",
                  agent: data.agent,
                  tool: data.tool,
                  input: data.input,
                });
                break;
              case "agent_chunk":
                dispatch({
                  type: "agent_chunk",
                  agent: data.agent,
                  chunk: data.chunk,
                });
                break;
              case "agent_done":
                dispatch({
                  type: "agent_done",
                  agent: data.agent,
                  score: data.score,
                  sources: data.sources,
                });
                break;
              case "oddsmaker_start":
                dispatch({ type: "oddsmaker_start" });
                break;
              case "odds":
                dispatch({ type: "odds", odds: data });
                break;
              case "audio":
                dispatch({ type: "audio", url: data.url });
                break;
              case "error":
                dispatch({ type: "error", message: data.message });
                break;
            }
          } catch {
            // malformed SSE chunk — skip
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        dispatch({ type: "error", message: (err as Error).message });
      }
    }
  }, [category]);

  const stopDebate = useCallback(() => {
    abortRef.current?.abort();
    dispatch({ type: "RESET" });
  }, []);

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <div className="max-w-7xl mx-auto px-6 py-8 space-y-8">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Oscar Night AI</h1>
            <p className="text-gray-500 text-sm mt-0.5">
              Three AI critics debate the 2026 nominees
            </p>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={state.phase === "running"}
              className="bg-gray-900 border border-gray-700 text-gray-300 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-gray-500 disabled:opacity-40 cursor-pointer"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {state.phase === "running" ? (
              <button
                onClick={stopDebate}
                className="px-4 py-2 bg-red-800 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                Stop
              </button>
            ) : (
              <button
                onClick={startDebate}
                className="px-4 py-2 bg-white hover:bg-gray-100 text-gray-900 text-sm font-semibold rounded-lg transition-colors"
              >
                {state.phase === "complete" ? "Run Again" : "Start Debate"}
              </button>
            )}
          </div>
        </div>

        {/* Oddsmaker banner */}
        {state.activeAgent === "oddsmaker" && (
          <div className="animate-fade-in flex items-center gap-2 text-sm text-gray-400 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
            <span className="animate-spin inline-block">⚙️</span>
            <span>The Oddsmaker is synthesizing all arguments…</span>
          </div>
        )}

        {/* 3-column agent layout */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {(Object.keys(AGENTS) as AgentKey[]).map((key) => (
            <div key={key} className="flex flex-col gap-3">
              <AgentCard
                agentKey={key}
                agentState={state.agents[key]}
                isActive={state.activeAgent === key}
              />
              <TranscriptPanel agentKey={key} agentState={state.agents[key]} />
            </div>
          ))}
        </div>

        {/* Odds chart */}
        {Object.keys(state.odds).length > 0 && (
          <div className="animate-fade-in bg-gray-900 border border-gray-800 rounded-xl p-6">
            <h2 className="text-base font-semibold text-white mb-5">
              📊 Win Probabilities — {category}
            </h2>
            <OddsChart odds={state.odds} />
          </div>
        )}

        {/* Error */}
        {state.error && (
          <div className="animate-fade-in bg-red-950/40 border border-red-800/50 rounded-xl p-4 text-red-300 text-sm">
            <span className="font-semibold">Error: </span>
            {state.error}
          </div>
        )}

        {/* Hidden audio — auto-plays when ElevenLabs audio event arrives */}
        <audio ref={audioRef} className="hidden" />
      </div>
    </div>
  );
}
