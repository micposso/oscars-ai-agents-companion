"use client";

import {
  useReducer, useEffect, useRef, useCallback, useState,
} from "react";
import { listCategories } from "@/data/nominees";

// ─── Types ────────────────────────────────────────────────────────────────────

type AgentKey  = "claude" | "gpt" | "gemini";
type AgentStatus = "waiting" | "thinking" | "searching" | "arguing" | "done";
type Phase = "idle" | "running" | "complete" | "error" | "circuit_breaker";

type ToolEvent  = { tool: string; input: string };
type TokenUsage = { input: number; output: number; total: number };

type AgentUIState = {
  status:    AgentStatus;
  text:      string;
  toolCalls: ToolEvent[];
  score:     number;
  sources:   string[];
  audioUrl:  string | null;
};

type DebateUIState = {
  phase:            Phase;
  activeAgent:      AgentKey | "oddsmaker" | null;
  agents:           Record<AgentKey, AgentUIState>;
  odds:             Record<string, number>;
  unverifiedClaims: string[];
  audioUrls:        Record<string, string>;
  tokenUsage:       Record<string, TokenUsage>;
  summaryAudioUrl:  string | null;
  error:            string | null;
  tickerLog:        string[];
};

type Action =
  | { type: "START" }
  | { type: "RESET" }
  | { type: "agent_start";  agent: AgentKey }
  | { type: "tool_call";    agent: AgentKey; tool: string; input: string }
  | { type: "agent_chunk";  agent: AgentKey; chunk: string }
  | { type: "agent_done";   agent: AgentKey; score: number; sources: string[]; audioUrl?: string; text?: string }
  | { type: "oddsmaker_start" }
  | { type: "odds";         odds: Record<string, number> }
  | { type: "audio";        agent: string; url: string }
  | { type: "report";       unverifiedClaims: string[]; tokenUsage: Record<string, TokenUsage> }
  | { type: "circuit_breaker"; message: string }
  | { type: "error";        message: string };

// ─── Agent config ─────────────────────────────────────────────────────────────

const AGENTS: Record<AgentKey, {
  label: string; personality: string; model: string;
  accent: string; glowColor: string; waveColor: string;
  cardBorder: string; cardBg: string; badgeBg: string; badgeText: string;
}> = {
  claude: {
    label: "The Cinephile", personality: "Artistic merit & craft", model: "Claude Sonnet 4.6",
    accent: "#3b82f6", glowColor: "#3b82f644", waveColor: "#60a5fa",
    cardBorder: "border-blue-900", cardBg: "bg-blue-950/20",
    badgeBg: "bg-blue-950", badgeText: "text-blue-400",
  },
  gpt: {
    label: "The Contrarian", personality: "Voting history & upsets", model: "GPT-4.1",
    accent: "#10b981", glowColor: "#10b98144", waveColor: "#34d399",
    cardBorder: "border-emerald-900", cardBg: "bg-emerald-950/20",
    badgeBg: "bg-emerald-950", badgeText: "text-emerald-400",
  },
  gemini: {
    label: "The Populist", personality: "Audience & cultural buzz", model: "Gemini 2.5 Pro",
    accent: "#c9a84c", glowColor: "#c9a84c44", waveColor: "#f0d080",
    cardBorder: "border-amber-900", cardBg: "bg-amber-950/20",
    badgeBg: "bg-amber-950", badgeText: "text-amber-400",
  },
};

// ─── Reducer ──────────────────────────────────────────────────────────────────

const defaultAgent: AgentUIState = {
  status: "waiting", text: "", toolCalls: [], score: 0, sources: [], audioUrl: null,
};

const initialState: DebateUIState = {
  phase: "idle", activeAgent: null,
  agents: { claude: { ...defaultAgent }, gpt: { ...defaultAgent }, gemini: { ...defaultAgent } },
  odds: {}, unverifiedClaims: [], audioUrls: {}, tokenUsage: {},
  summaryAudioUrl: null, error: null, tickerLog: [],
};

function addTicker(log: string[], entry: string): string[] {
  return [entry, ...log].slice(0, 5);
}

function reducer(state: DebateUIState, action: Action): DebateUIState {
  switch (action.type) {
    case "START":
      return {
        ...initialState, phase: "running",
        agents: { claude: { ...defaultAgent }, gpt: { ...defaultAgent }, gemini: { ...defaultAgent } },
      };
    case "RESET":
      return initialState;
    case "agent_start":
      return {
        ...state, activeAgent: action.agent,
        agents: { ...state.agents, [action.agent]: { ...state.agents[action.agent], status: "thinking" } },
      };
    case "tool_call": {
      const isSearch = action.tool === "web_search" || action.tool === "challenge_claim";
      const icon = action.tool === "challenge_claim" ? "⚡" : "🔍";
      const label = AGENTS[action.agent]?.label ?? action.agent;
      const entry = `${icon} ${label}: ${action.input.slice(0, 80)}`;
      return {
        ...state,
        tickerLog: addTicker(state.tickerLog, entry),
        agents: {
          ...state.agents,
          [action.agent]: {
            ...state.agents[action.agent],
            status: isSearch ? "searching" : state.agents[action.agent].status,
            toolCalls: [...state.agents[action.agent].toolCalls, { tool: action.tool, input: action.input }],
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
            audioUrl: action.audioUrl ?? null,
            text: action.text ?? state.agents[action.agent].text,
          },
        },
      };
    case "oddsmaker_start":
      return { ...state, activeAgent: "oddsmaker" };
    case "odds":
      return { ...state, odds: action.odds, phase: "complete", activeAgent: null };
    case "audio": {
      if (action.agent === "summarizer") return { ...state, summaryAudioUrl: action.url };
      return {
        ...state,
        audioUrls: { ...state.audioUrls, [action.agent]: action.url },
        agents: action.agent in state.agents
          ? { ...state.agents, [action.agent as AgentKey]: { ...state.agents[action.agent as AgentKey], audioUrl: action.url } }
          : state.agents,
      };
    }
    case "report":
      return { ...state, unverifiedClaims: action.unverifiedClaims, tokenUsage: action.tokenUsage };
    case "circuit_breaker":
      return { ...state, phase: "circuit_breaker", error: action.message };
    case "error":
      return { ...state, phase: "error", error: action.message };
    default:
      return state;
  }
}

// ─── Intro agent config (4 cards including judge) ────────────────────────────

const INTRO_AGENTS = [
  {
    key: "claude",
    img: "/agents/claude.png",
    label: "The Cinephile",
    role: "Artistic merit & craft",
    model: "Claude Sonnet 4.6",
    accent: "#3b82f6",
    border: "border-blue-900",
    bg: "bg-blue-950/20",
    fallback: "C",
  },
  {
    key: "gpt",
    img: "/agents/gpt.png",
    label: "The Contrarian",
    role: "Voting history & upsets",
    model: "GPT-4.1",
    accent: "#10b981",
    border: "border-emerald-900",
    bg: "bg-emerald-950/20",
    fallback: "G",
  },
  {
    key: "gemini",
    img: "/agents/gemini.png",
    label: "The Populist",
    role: "Audience & cultural buzz",
    model: "Gemini 2.5 Pro",
    accent: "#c9a84c",
    border: "border-amber-900",
    bg: "bg-amber-950/20",
    fallback: "◆",
  },
  {
    key: "judge",
    img: "/agents/agent4.png",
    label: "The Judge",
    role: "Final verdict & odds",
    model: "GPT-4o-mini",
    accent: "#c9a84c",
    border: "border-amber-800",
    bg: "bg-amber-950/10",
    fallback: "⚖",
  },
] as const;

function AgentIntroCard({ agent }: { agent: typeof INTRO_AGENTS[number] }) {
  const [hasImage, setHasImage] = useState(true);
  return (
    <div
      className={`flex flex-col items-center gap-4 rounded-2xl border p-6 ${agent.bg} ${agent.border} transition-all duration-300 hover:scale-[1.02]`}
      style={{ "--glow-color": agent.accent + "33" } as React.CSSProperties}
    >
      {/* Avatar */}
      <div
        className="w-20 h-20 rounded-full overflow-hidden flex items-center justify-center text-3xl font-bold border-2 shrink-0"
        style={{ borderColor: agent.accent + "66", background: agent.accent + "18", color: agent.accent }}
      >
        {hasImage ? (
          <img
            src={agent.img}
            alt={agent.label}
            className="w-full h-full object-cover"
            onError={() => setHasImage(false)}
          />
        ) : agent.fallback}
      </div>

      {/* Info */}
      <div className="text-center space-y-1">
        <div className="text-sm font-semibold text-white">{agent.label}</div>
        <div className="text-[11px] text-zinc-500">{agent.role}</div>
        <div
          className="text-[10px] font-mono px-2 py-0.5 rounded-full border inline-block mt-1"
          style={{ borderColor: agent.accent + "33", color: agent.accent + "cc" }}
        >
          {agent.model}
        </div>
      </div>
    </div>
  );
}

// ─── WaveformBars ─────────────────────────────────────────────────────────────

function WaveformBars({ active, color, size = "md" }: { active: boolean; color: string; size?: "sm" | "md" | "lg" }) {
  const delays  = ["0ms", "100ms", "200ms", "300ms", "200ms"];
  const heights = size === "lg" ? "28px" : size === "sm" ? "14px" : "20px";
  const width   = size === "sm" ? "2px" : "3px";
  return (
    <div className="flex items-end gap-[3px]" style={{ height: size === "lg" ? "32px" : size === "sm" ? "16px" : "24px" }}>
      {delays.map((delay, i) => (
        <div
          key={i}
          className={active ? "wave-bar rounded-sm" : "rounded-sm"}
          style={{
            width,
            height: active ? heights : "3px",
            backgroundColor: active ? color : "#2a2a2a",
            animationDelay: delay,
          }}
        />
      ))}
    </div>
  );
}

// ─── StatusBadge ─────────────────────────────────────────────────────────────

const STATUS_MAP: Record<AgentStatus, { label: string; cls: string }> = {
  waiting:   { label: "Waiting",   cls: "bg-zinc-900 text-zinc-600 border-zinc-800" },
  thinking:  { label: "Thinking",  cls: "bg-indigo-950/80 text-indigo-400 border-indigo-900 animate-pulse" },
  searching: { label: "Searching", cls: "bg-purple-950/80 text-purple-400 border-purple-900 animate-pulse" },
  arguing:   { label: "Arguing",   cls: "bg-emerald-950/80 text-emerald-400 border-emerald-900" },
  done:      { label: "Done",      cls: "bg-zinc-900 text-zinc-500 border-zinc-800" },
};

function StatusBadge({ status }: { status: AgentStatus }) {
  const { label, cls } = STATUS_MAP[status];
  return (
    <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${cls}`}>
      {label}
    </span>
  );
}

// ─── AgentAvatar ──────────────────────────────────────────────────────────────

const AGENT_FALLBACK: Record<AgentKey, string> = { claude: "C", gpt: "G", gemini: "◆" };

function AgentAvatar({ agentKey, accent }: { agentKey: AgentKey; accent: string }) {
  const [hasImage, setHasImage] = useState(true);
  return (
    <div
      className="w-16 h-16 rounded-full overflow-hidden flex items-center justify-center text-2xl font-bold border shrink-0"
      style={{ borderColor: accent + "44", background: accent + "18", color: accent }}
    >
      {hasImage ? (
        <img
          src={`/agents/${agentKey}.png`}
          alt={agentKey}
          className="w-full h-full object-cover"
          onError={() => setHasImage(false)}
        />
      ) : (
        AGENT_FALLBACK[agentKey]
      )}
    </div>
  );
}

// ─── Tool chip definitions ────────────────────────────────────────────────────

const TOOL_META: Record<string, { label: string; icon: React.ReactNode }> = {
  web_search: {
    label: "Search",
    icon: (
      <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="6.5" cy="6.5" r="4" />
        <path d="M10 10L14 14" strokeLinecap="round" />
      </svg>
    ),
  },
  challenge_claim: {
    label: "Challenge",
    icon: (
      <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
        <path d="M8 1.5L9.8 6H14.5L10.6 8.9L12 13.5L8 10.8L4 13.5L5.4 8.9L1.5 6H6.2L8 1.5Z" />
      </svg>
    ),
  },
  cite_source: {
    label: "Cite",
    icon: (
      <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M3 4h10M3 7h10M3 10h5" strokeLinecap="round" />
        <circle cx="12.5" cy="12.5" r="2" />
        <path d="M11 11l1.5 1.5" strokeLinecap="round" />
      </svg>
    ),
  },
};

// ─── ToolChips ────────────────────────────────────────────────────────────────

function ToolChips({ toolCalls, accent }: { toolCalls: ToolEvent[]; accent: string }) {
  if (toolCalls.length === 0) return null;

  // Count calls per tool type
  const counts: Record<string, number> = {};
  for (const tc of toolCalls) counts[tc.tool] = (counts[tc.tool] ?? 0) + 1;

  return (
    <div className="flex items-center gap-1.5 px-5 pb-3 flex-wrap">
      {Object.entries(counts).map(([tool, count]) => {
        const meta = TOOL_META[tool] ?? { label: tool, icon: <span>⚙</span> };
        return (
          <div
            key={tool}
            className="fade-in-up flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-mono border"
            style={{
              borderColor: accent + "44",
              background: accent + "12",
              color: accent + "cc",
            }}
            title={`${meta.label}: ${count} call${count !== 1 ? "s" : ""}`}
          >
            {meta.icon}
            <span>{meta.label}</span>
            {count > 1 && (
              <span
                className="rounded-full px-1 text-[9px] font-bold"
                style={{ background: accent + "30" }}
              >
                {count}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── JudgeCard ────────────────────────────────────────────────────────────────

function JudgeCard({
  odds, winner, summaryAudioUrl, onPlay,
}: {
  odds: Record<string, number>; winner: string; summaryAudioUrl: string | null; onPlay: () => void;
}) {
  const [hasImage, setHasImage] = useState(true);
  return (
    <div
      className="verdict-reveal rounded-2xl border overflow-hidden"
      style={{ borderColor: "#c9a84c33", background: "linear-gradient(135deg, #0f0d00, #0a0900)" }}
    >
      {/* Gold top bar */}
      <div className="h-[2px]" style={{ background: "linear-gradient(90deg, transparent, #c9a84c, transparent)" }} />

      {/* Header */}
      <div className="flex items-center gap-4 p-5 pb-4">
        <div
          className="w-16 h-16 rounded-full overflow-hidden flex items-center justify-center text-2xl font-bold border shrink-0"
          style={{ borderColor: "#c9a84c44", background: "#c9a84c18", color: "#c9a84c" }}
        >
          {hasImage ? (
            <img src="/agents/agent4.png" alt="Judge" className="w-full h-full object-cover" onError={() => setHasImage(false)} />
          ) : "⚖"}
        </div>
        <div>
          <div className="text-sm font-semibold text-white leading-tight">The Judge</div>
          <div className="text-[11px] text-zinc-500 mt-0.5">Oddsmaker · GPT-4o-mini</div>
        </div>
        <div className="ml-auto text-right">
          <div className="text-[9px] font-mono uppercase tracking-widest text-zinc-600 mb-1">Predicted Winner</div>
          <div className="text-sm font-bold text-gold-gradient leading-tight max-w-[160px] text-right">{winner}</div>
        </div>
      </div>

      {/* Odds chart */}
      <div className="px-5 pb-4">
        <OddsChart odds={odds} winner={winner} />
      </div>

      {/* Audio */}
      {summaryAudioUrl && (
        <div className="px-5 pb-5 pt-1 border-t" style={{ borderColor: "#c9a84c22" }}>
          <button
            onClick={onPlay}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90"
            style={{ border: "1px solid #c9a84c66", color: "#f0d080", background: "linear-gradient(135deg, #1a1400, #0f0d00)" }}
          >
            <WaveformBars active={false} color="#c9a84c" size="sm" />
            <span>▶ Hear the verdict</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─── CriticCard ───────────────────────────────────────────────────────────────

function CriticCard({
  agentKey, agentState, isActive, onPlay,
}: {
  agentKey: AgentKey; agentState: AgentUIState; isActive: boolean; onPlay: () => void;
}) {
  const cfg = AGENTS[agentKey];
  const isSpeaking = isActive && (agentState.status === "thinking" || agentState.status === "arguing");
  const transcriptRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
    }
  }, [agentState.text]);

  return (
    <div
      className={`
        relative flex flex-col rounded-2xl border overflow-hidden transition-all duration-500
        ${cfg.cardBg} ${cfg.cardBorder}
        ${isActive ? "glow-active" : ""}
      `}
      style={{ "--glow-color": cfg.glowColor } as React.CSSProperties}
    >
      {/* Active indicator bar */}
      <div
        className="absolute top-0 left-0 right-0 h-[2px] transition-opacity duration-300"
        style={{ background: `linear-gradient(90deg, transparent, ${cfg.accent}, transparent)`, opacity: isActive ? 1 : 0 }}
      />

      {/* Card header */}
      <div className="flex items-start justify-between p-5 pb-3">
        <div className="flex items-center gap-3">
          <AgentAvatar agentKey={agentKey} accent={cfg.accent} />

          <div>
            <div className="text-sm font-semibold text-white leading-tight">{cfg.label}</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">{cfg.personality}</div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusBadge status={agentState.status} />
          {agentState.status === "done" && agentState.score > 0 && (
            <span className="text-[10px] font-mono" style={{ color: cfg.accent }}>
              {agentState.score}/10
            </span>
          )}
        </div>
      </div>

      {/* Waveform + tool chips */}
      <div className="flex items-center justify-between px-5 py-2">
        <WaveformBars active={isSpeaking} color={cfg.waveColor} />
        <span className="text-[10px] font-mono text-zinc-600">{cfg.model}</span>
      </div>

      <ToolChips toolCalls={agentState.toolCalls} accent={cfg.accent} />

      {/* Transcript */}
      <div
        ref={transcriptRef}
        className="flex-1 mx-4 mb-2 overflow-y-auto max-h-52 min-h-[80px]"
        style={{ scrollbarWidth: "none" }}
      >
        {agentState.status === "waiting" ? (
          <div className="text-xs text-zinc-700 italic py-4 text-center">Standing by…</div>
        ) : !agentState.text ? (
          <div className="text-xs text-zinc-700 italic py-4 text-center">Researching…</div>
        ) : (
          <p className="text-[12px] text-zinc-300 leading-relaxed whitespace-pre-wrap fade-in-up">
            {agentState.text}
          </p>
        )}
      </div>

      {/* Audio play button */}
      {agentState.audioUrl && (
        <div className="px-4 pb-4">
          <button
            onClick={onPlay}
            className="fade-in-up flex items-center gap-2 text-xs font-mono px-3 py-1.5 rounded-lg border transition-all hover:bg-white/5"
            style={{ borderColor: cfg.accent + "44", color: cfg.accent }}
          >
            <span>▶</span>
            <span>Play argument</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─── ActivityTicker ───────────────────────────────────────────────────────────

function ActivityTicker({ entries }: { entries: string[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="border border-zinc-800 rounded-xl bg-zinc-950/60 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-zinc-800">
        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">Live Activity</span>
      </div>
      <div className="px-4 py-2 space-y-1">
        {entries.map((entry, i) => (
          <div
            key={i}
            className="ticker-entry flex items-start gap-2 text-[11px] font-mono"
            style={{ opacity: 1 - i * 0.18 }}
          >
            <span className="text-zinc-700 shrink-0">{String(i + 1).padStart(2, "0")}</span>
            <span className="text-zinc-400 truncate">{entry}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── OddsChart ────────────────────────────────────────────────────────────────

function OddsChart({ odds, winner }: { odds: Record<string, number>; winner: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 120);
    return () => clearTimeout(t);
  }, []);
  const sorted = Object.entries(odds).sort(([, a], [, b]) => b - a);

  return (
    <div className="space-y-3">
      {sorted.map(([nominee, prob]) => {
        const isWinner = nominee === winner;
        const pct = (prob * 100).toFixed(1);
        return (
          <div key={nominee} className="fade-in-up">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                {isWinner && <span className="text-base leading-none" style={{ filter: "drop-shadow(0 0 6px #c9a84c)" }}>🏆</span>}
                <span className={`text-sm ${isWinner ? "font-semibold text-gold-gradient" : "text-zinc-400"}`}>
                  {nominee}
                </span>
              </div>
              <span className="text-xs font-mono tabular-nums" style={{ color: isWinner ? "#f0d080" : "#4a4a4a" }}>
                {pct}%
              </span>
            </div>
            <div className="h-[6px] rounded-full overflow-hidden" style={{ background: "#1a1a1a" }}>
              <div
                className={`h-full rounded-full bar-grow`}
                style={{
                  width: ready ? `${prob * 100}%` : "0%",
                  background: isWinner
                    ? "linear-gradient(90deg, #7a6030, #c9a84c, #f0d080)"
                    : "#2a2a2a",
                  boxShadow: isWinner ? "0 0 12px #c9a84c55" : "none",
                  transition: "width 1.2s cubic-bezier(0.16,1,0.3,1)",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── StatsPanel ───────────────────────────────────────────────────────────────

const COST_RATES: Record<string, { in: number; out: number }> = {
  claude:    { in: 3.00,  out: 15.00 },
  gpt:       { in: 2.00,  out: 8.00  },
  gemini:    { in: 1.25,  out: 10.00 },
  oddsmaker: { in: 0.15,  out: 0.60  },
};

const AGENT_LABELS: Record<string, string> = {
  claude: "Claude Sonnet 4.6", gpt: "GPT-4.1",
  gemini: "Gemini 2.5 Pro", oddsmaker: "GPT-4o-mini (Oddsmaker)",
};

function costUSD(key: string, usage: TokenUsage): number {
  const rate = COST_RATES[key];
  if (!rate) return 0;
  return (usage.input / 1_000_000) * rate.in + (usage.output / 1_000_000) * rate.out;
}

function StatsPanel({ tokenUsage }: { tokenUsage: Record<string, TokenUsage> }) {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(tokenUsage);
  if (entries.length === 0) return null;

  const totalCost  = entries.reduce((s, [k, u]) => s + costUSD(k, u), 0);
  const totalTokens = entries.reduce((s, [, u]) => s + u.total, 0);

  const costColor = totalCost < 0.10
    ? "text-emerald-400"
    : totalCost < 0.30
    ? "text-amber-400"
    : "text-red-400";

  return (
    <div className="border border-zinc-800 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-3 text-sm">
          <span className="text-zinc-500">📊</span>
          <span className="text-zinc-400 font-medium">Debate Stats</span>
          <span className={`text-xs font-mono ${costColor}`}>${totalCost.toFixed(4)}</span>
          <span className="text-xs font-mono text-zinc-600">{totalTokens.toLocaleString()} tokens</span>
        </div>
        <span className="text-zinc-600 text-xs">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="border-t border-zinc-800 px-5 py-4 fade-in-up">
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="text-zinc-600">
                <th className="text-left pb-2 font-normal">Model</th>
                <th className="text-right pb-2 font-normal">In</th>
                <th className="text-right pb-2 font-normal">Out</th>
                <th className="text-right pb-2 font-normal">Total</th>
                <th className="text-right pb-2 font-normal">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {entries.map(([key, usage]) => (
                <tr key={key} className="text-zinc-400">
                  <td className="py-1.5 text-zinc-300">{AGENT_LABELS[key] ?? key}</td>
                  <td className="py-1.5 text-right">{usage.input.toLocaleString()}</td>
                  <td className="py-1.5 text-right">{usage.output.toLocaleString()}</td>
                  <td className="py-1.5 text-right">{usage.total.toLocaleString()}</td>
                  <td className={`py-1.5 text-right ${costColor}`}>${costUSD(key, usage).toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-zinc-700">
                <td className="pt-2 text-zinc-300 font-semibold">Total</td>
                <td colSpan={3} className="pt-2 text-right text-zinc-400">{totalTokens.toLocaleString()}</td>
                <td className={`pt-2 text-right font-semibold ${costColor}`}>${totalCost.toFixed(4)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Toast ────────────────────────────────────────────────────────────────────

function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { setLeaving(true); setTimeout(onDone, 250); }, 3000);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-zinc-200 shadow-xl ${leaving ? "toast-out" : "toast-in"}`}>
      {message}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Page() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [category, setCategory]   = useState("Best Picture");
  const [toast, setToast]         = useState<string | null>(null);
  const [statsOpen]               = useState(false); void statsOpen;
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const summaryAudioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef  = useRef<AbortController | null>(null);
  const categories = listCategories(2026);
  const debateStarted = state.phase !== "idle";

  // ── Play agent audio ───────────────────────────────────────────────────────

  const playAudio = useCallback((url: string, ref: HTMLAudioElement | null) => {
    if (!ref) return;
    ref.src = url;
    ref.play().catch(console.error);
  }, []);

  // ── SSE consumer ──────────────────────────────────────────────────────────

  const startDebate = useCallback(async () => {
    dispatch({ type: "START" });
    abortRef.current?.abort();
    abortRef.current = new AbortController();

    try {
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: 2026, category }),
        signal: abortRef.current.signal,
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!res.body) throw new Error("No response body");

      const reader  = res.body.getReader();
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
          let eventType = "message", dataStr = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim();
            else if (line.startsWith("data: ")) dataStr = line.slice(6).trim();
          }
          if (!dataStr) continue;
          try {
            const data = JSON.parse(dataStr);
            switch (eventType) {
              case "agent_start":     dispatch({ type: "agent_start",  agent: data.agent }); break;
              case "tool_call":       dispatch({ type: "tool_call",    agent: data.agent, tool: data.tool, input: data.input }); break;
              case "agent_chunk":     dispatch({ type: "agent_chunk",  agent: data.agent, chunk: data.chunk }); break;
              case "agent_done":      dispatch({ type: "agent_done",   agent: data.agent, score: data.score, sources: data.sources, audioUrl: data.audioUrl, text: data.text }); break;
              case "oddsmaker_start": dispatch({ type: "oddsmaker_start" }); break;
              case "odds":            dispatch({ type: "odds", odds: data }); break;
              case "audio":           dispatch({ type: "audio", agent: data.agent, url: data.url }); break;
              case "report":          dispatch({ type: "report", unverifiedClaims: data.unverifiedClaims ?? [], tokenUsage: data.tokenUsage ?? {} }); break;
              case "circuit_breaker": dispatch({ type: "circuit_breaker", message: data.message }); break;
              case "error":           dispatch({ type: "error", message: data.message }); break;
            }
          } catch { /* skip malformed chunk */ }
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

  // ── Share ──────────────────────────────────────────────────────────────────

  const share = useCallback(async () => {
    try {
      const res = await fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category }) });
      const { url } = await res.json();
      await navigator.clipboard.writeText(url);
      setToast("Link copied to clipboard!");
    } catch {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Link copied!");
    }
  }, [category]);

  // ── Derived ────────────────────────────────────────────────────────────────

  const sortedOdds = Object.entries(state.odds).sort(([, a], [, b]) => b - a);
  const winner     = sortedOdds[0]?.[0] ?? "";
  const showVerdict = Object.keys(state.odds).length > 0;
  const showDebate  = state.phase !== "idle";

  return (
    <div className="film-grain min-h-screen bg-[#080808] text-white">
      <div className="max-w-6xl mx-auto px-5 py-12 space-y-16">

        {/* ── Hero ─────────────────────────────────────────────────────────── */}
        <section className="text-center space-y-6 pt-8">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono text-zinc-600 border border-zinc-800 rounded-full px-4 py-1.5 mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            2026 Academy Awards
          </div>

          <h1 className="text-5xl md:text-7xl font-bold tracking-tight leading-none whitespace-nowrap">
            <span className="text-gold-gradient">Oscar Night</span>
            <span className="text-white"> AI Companion</span>
          </h1>

          <p className="text-zinc-500 text-lg md:text-xl max-w-md mx-auto">
            3 AI models. 10 nominees. One verdict.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            {/* Category selector */}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={state.phase === "running"}
              className="bg-zinc-900 border border-zinc-700 text-zinc-300 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-zinc-500 disabled:opacity-40 cursor-pointer appearance-none"
            >
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            {state.phase === "running" ? (
              <button
                onClick={stopDebate}
                className="px-6 py-2.5 rounded-xl border border-red-800 text-red-400 text-sm font-medium hover:bg-red-950/40 transition-all"
              >
                Stop Debate
              </button>
            ) : (
              <button
                onClick={startDebate}
                className="group relative px-8 py-2.5 rounded-xl text-sm font-semibold transition-all duration-300 overflow-hidden"
                style={{
                  border: "1px solid #c9a84c66",
                  color: "#f0d080",
                  background: "linear-gradient(135deg, #1a1400, #0f0d00)",
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "#c9a84caa"; (e.currentTarget as HTMLButtonElement).style.boxShadow = "0 0 24px #c9a84c22"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "#c9a84c66"; (e.currentTarget as HTMLButtonElement).style.boxShadow = ""; }}
              >
                {state.phase === "complete" ? "Run Again" : "Start the Debate"}
              </button>
            )}
          </div>
        </section>

        {/* ── Agent intro cards (idle only) ───────────────────────────────── */}
        {state.phase === "idle" && (
          <section className="fade-in-up">
            <div className="flex items-center gap-3 mb-5">
              <div className="h-px flex-1 bg-zinc-800" />
              <span className="text-[11px] font-mono text-zinc-600 uppercase tracking-widest">The Panel</span>
              <div className="h-px flex-1 bg-zinc-800" />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {INTRO_AGENTS.map((agent) => (
                <AgentIntroCard key={agent.key} agent={agent} />
              ))}
            </div>
          </section>
        )}

        {/* ── Circuit breaker banner ───────────────────────────────────────── */}
        {state.phase === "circuit_breaker" && (
          <div className="budget-banner border border-red-800/60 bg-red-950/30 rounded-xl px-6 py-4 flex items-center gap-3">
            <span className="text-xl">⚡</span>
            <div>
              <div className="text-sm font-semibold text-red-300">Budget Limit Reached</div>
              <div className="text-xs text-red-500 mt-0.5">{state.error}</div>
            </div>
          </div>
        )}

        {/* ── Error banner ─────────────────────────────────────────────────── */}
        {state.phase === "error" && (
          <div className="fade-in-up border border-red-900/50 bg-red-950/20 rounded-xl px-5 py-4 text-sm text-red-400">
            <span className="font-semibold">Error: </span>{state.error}
          </div>
        )}

        {/* ── Debate stage ─────────────────────────────────────────────────── */}
        {showDebate && (
          <section className="space-y-5 fade-in-up">
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-zinc-800" />
              <span className="text-[11px] font-mono text-zinc-600 uppercase tracking-widest">The Panel</span>
              <div className="h-px flex-1 bg-zinc-800" />
            </div>

            {/* Judge verdict — slides in above the panel, pushing cards down */}
            {showVerdict && (
              <div className="slide-down">
                <JudgeCard
                  odds={state.odds}
                  winner={winner}
                  summaryAudioUrl={state.summaryAudioUrl}
                  onPlay={() => state.summaryAudioUrl && playAudio(state.summaryAudioUrl, summaryAudioRef.current)}
                />
              </div>
            )}

            {/* Oddsmaker banner */}
            {state.activeAgent === "oddsmaker" && (
              <div className="fade-in-up flex items-center gap-3 border border-zinc-800 bg-zinc-950/80 rounded-xl px-4 py-3">
                <WaveformBars active size="sm" color="#c9a84c" />
                <span className="text-sm text-zinc-400 font-mono">The Oddsmaker is synthesizing the verdict…</span>
              </div>
            )}

            {/* Critic cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(Object.keys(AGENTS) as AgentKey[]).map((key) => (
                <CriticCard
                  key={key}
                  agentKey={key}
                  agentState={state.agents[key]}
                  isActive={state.activeAgent === key}
                  onPlay={() => {
                    const url = state.agents[key].audioUrl;
                    if (url) playAudio(url, audioRefs.current[key] ?? null);
                  }}
                />
              ))}
            </div>

            {/* Activity ticker */}
            <ActivityTicker entries={state.tickerLog} />

            {/* Unverified claims */}
            {state.unverifiedClaims.length > 0 && (
              <div className="fade-in-up border border-zinc-800 rounded-xl px-4 py-3 space-y-1">
                <div className="text-[10px] font-mono text-zinc-600 uppercase tracking-widest mb-2">
                  ⚠ Unverified claims flagged
                </div>
                {state.unverifiedClaims.map((c, i) => (
                  <div key={i} className="text-[11px] text-red-500/70 font-mono">— {c}</div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ── Stats ────────────────────────────────────────────────────────── */}
        {Object.keys(state.tokenUsage).length > 0 && (
          <section className="fade-in-up">
            <StatsPanel tokenUsage={state.tokenUsage} />
          </section>
        )}

        {/* ── Share ────────────────────────────────────────────────────────── */}
        {(state.phase === "complete" || state.phase === "circuit_breaker") && (
          <section className="fade-in-up flex justify-center pb-8">
            <button
              onClick={share}
              className="flex items-center gap-2 px-5 py-2 rounded-xl border border-zinc-700 text-zinc-400 text-sm hover:border-zinc-500 hover:text-zinc-200 transition-all"
            >
              <span>↗</span>
              <span>Share this debate</span>
            </button>
          </section>
        )}
      </div>

      {/* Hidden audio elements */}
      {(Object.keys(AGENTS) as AgentKey[]).map((key) => (
        <audio key={key} ref={(el) => { audioRefs.current[key] = el; }} className="hidden" />
      ))}
      <audio ref={summaryAudioRef} className="hidden" />

      {/* Toast */}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
