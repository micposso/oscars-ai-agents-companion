import "dotenv/config";
import { config } from "dotenv";
import path from "path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { randomUUID } from "crypto";
import { debateGraph } from "../lib/debateGraph";
import { getCitations } from "../lib/tools";
import { getNominees, listCategories } from "../data/nominees";

// ─── Config ───────────────────────────────────────────────────────────────────

const YEAR = 2026;
const CATEGORY = process.env.CATEGORY ?? "Best Picture";

// Resolve nominees from data file — pass CATEGORY env var to override
// e.g. CATEGORY="Directing" npx tsx --env-file=.env.local scripts/runDebate.ts
let NOMINEES: string[];
try {
  NOMINEES = getNominees(YEAR, CATEGORY);
} catch (e) {
  console.error((e as Error).message);
  console.error(`\nAvailable categories for ${YEAR}:\n  ${listCategories(YEAR).join("\n  ")}`);
  process.exit(1);
}

// ─── Formatting helpers ───────────────────────────────────────────────────────

const HR = "─".repeat(72);
const HR2 = "═".repeat(72);

function header(title: string) {
  console.log(`\n${HR2}`);
  console.log(`  ${title}`);
  console.log(HR2);
}

function section(title: string) {
  console.log(`\n${HR}`);
  console.log(`  ${title}`);
  console.log(HR);
}

function oddsBar(prob: number, width = 40): string {
  const filled = Math.round(prob * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  header(`OSCAR NIGHT AI  ·  ${YEAR} — ${CATEGORY}`);

  console.log(`\nNominees:`);
  NOMINEES.forEach((n, i) => console.log(`  ${i + 1}. ${n}`));
  console.log(`\nStarting debate...\n`);

  const runId = randomUUID();
  const startedAt = Date.now();

  console.log(`  Run ID: ${runId}\n`);

  const state = await debateGraph.invoke(
    { nominees: NOMINEES, runId },
    { recursionLimit: 50 }
  );

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);

  // ── Agent arguments ────────────────────────────────────────────────────────

  const agents = [
    { key: "claude" as const, label: '🎬  THE CINEPHILE   (Claude Sonnet 4.6)', citationKey: "claude",    tokenKey: "claude"    },
    { key: "gpt"    as const, label: '🎲  THE CONTRARIAN  (GPT-4.1)',           citationKey: "gpt",       tokenKey: "gpt"       },
    { key: "gemini" as const, label: '📣  THE POPULIST    (Gemini 2.5 Pro)',    citationKey: "gemini",    tokenKey: "gemini"    },
  ];

  const citations = getCitations();

  for (const agent of agents) {
    const arg = state.arguments[agent.key];
    section(`${agent.label}   [confidence: ${arg.score}/10]`);
    console.log(`\n${arg.text.trim()}`);

    const agentCitations = citations[agent.citationKey] ?? [];
    if (agentCitations.length > 0) {
      console.log(`\nSources cited:`);
      agentCitations.forEach((c, i) => {
        console.log(`  [${i + 1}] ${c.url}`);
        console.log(`      ${c.summary}`);
      });
    }
  }

  // ── Unverified claims ──────────────────────────────────────────────────────

  if (state.unverified_claims.length > 0) {
    section("⚠️   UNVERIFIED CLAIMS FLAGGED DURING DEBATE");
    state.unverified_claims.forEach((claim, i) => {
      console.log(`  ${i + 1}. ${claim}`);
    });
  }

  // ── Odds table ─────────────────────────────────────────────────────────────

  header("📊  FINAL WIN PROBABILITIES");

  const sorted = Object.entries(state.odds).sort(([, a], [, b]) => b - a);

  if (sorted.length === 0) {
    console.log("\n  (Oddsmaker did not return parseable odds)");
  } else {
    console.log();
    sorted.forEach(([nominee, prob]) => {
      const pct = (prob * 100).toFixed(1).padStart(5);
      const bar = oddsBar(prob);
      const flag = prob === sorted[0][1] ? "  ◀ PREDICTED WINNER" : "";
      console.log(`  ${pct}%  ${bar}  ${nominee}${flag}`);
    });
  }

  // ── Token usage ────────────────────────────────────────────────────────────

  section("🔢  TOKEN USAGE");

  const TOKEN_ROWS = [
    { key: "claude",    label: "The Cinephile   (Claude Sonnet 4.6)" },
    { key: "gpt",       label: "The Contrarian  (GPT-4.1)"           },
    { key: "gemini",    label: "The Populist    (Gemini 2.5 Pro)"    },
    { key: "oddsmaker", label: "The Oddsmaker   (GPT-4o-mini)"       },
  ];

  let grandTotal = 0;
  console.log(`\n  ${"Agent".padEnd(42)} ${"In".padStart(8)} ${"Out".padStart(8)} ${"Total".padStart(10)}`);
  console.log(`  ${"─".repeat(72)}`);
  for (const row of TOKEN_ROWS) {
    const t = state.tokenUsage?.[row.key];
    if (t) {
      grandTotal += t.total;
      console.log(
        `  ${row.label.padEnd(42)} ${t.input.toLocaleString().padStart(8)} ${t.output.toLocaleString().padStart(8)} ${t.total.toLocaleString().padStart(10)}`
      );
    }
  }
  console.log(`  ${"─".repeat(72)}`);
  console.log(`  ${"GRAND TOTAL".padEnd(42)} ${" ".padStart(8)} ${" ".padStart(8)} ${grandTotal.toLocaleString().padStart(10)}`);

  // ── Audio files ────────────────────────────────────────────────────────────

  if (Object.keys(state.audioUrls ?? {}).length > 0) {
    section("🎙  AUDIO FILES");
    console.log();
    for (const [agent, url] of Object.entries(state.audioUrls)) {
      console.log(`  ${agent.padEnd(12)} public${url}`);
    }
  }

  // ── Footer ─────────────────────────────────────────────────────────────────

  console.log(`\n${HR2}`);
  console.log(`  Completed in ${elapsed}s  ·  ${state.messages.length} agent turns  ·  ${grandTotal.toLocaleString()} total tokens`);
  console.log(HR2 + "\n");
}

main().catch((err) => {
  console.error("Debate failed:", err);
  process.exit(1);
});
