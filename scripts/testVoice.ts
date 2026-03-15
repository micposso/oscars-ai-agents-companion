import "dotenv/config";
import { config } from "dotenv";
import path from "path";
import fs from "fs";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { generateAgentVoice } from "../lib/voiceService";

const RUN_ID = "voice-test";

const AGENTS: { name: string; label: string; line: string }[] = [
  {
    name: "claude",
    label: "The Cinephile",
    line: "Sinners is a masterclass in visual storytelling. Ryan Coogler's command of light and shadow elevates it beyond genre — this is the kind of cinema the Academy was made to honour.",
  },
  {
    name: "gpt",
    label: "The Contrarian",
    line: "Everyone's crowning Sinners, but the Academy has a long history of rewarding the safe prestige pick over the daring one. Don't sleep on Hamnet — Spielberg and Mendes is a combination that plays well with older voters.",
  },
  {
    name: "gemini",
    label: "The Populist",
    line: "Sinners has a ninety-two percent audience score on Rotten Tomatoes and dominated social media for three months straight. When critics and audiences agree this strongly, the Academy tends to follow.",
  },
  {
    name: "summarizer",
    label: "The Judge",
    line: "After weighing all arguments, the probability model gives Sinners a fifty-eight percent chance of taking Best Picture, with Hamnet as the primary upset threat at twenty-four percent.",
  },
];

async function main() {
  console.log("\n🎙  Oscar Night AI — Voice Test");
  console.log("─".repeat(52));
  console.log(`Output dir: public/audio/${RUN_ID}/\n`);

  if (!process.env.ELEVENLABS_API_KEY || process.env.ELEVENLABS_API_KEY.startsWith("your_")) {
    console.error("✗ ELEVENLABS_API_KEY is not set in .env.local");
    process.exit(1);
  }

  let allPassed = true;

  for (const agent of AGENTS) {
    process.stdout.write(`  Generating ${agent.label.padEnd(18)} (${agent.name}) … `);
    try {
      const url = await generateAgentVoice(agent.name, agent.line, RUN_ID);
      const filePath = path.join(process.cwd(), "public", url);
      const size = fs.statSync(filePath).size;
      console.log(`✔  ${url}  (${(size / 1024).toFixed(1)} KB)`);
    } catch (err) {
      console.log(`✗  ${(err as Error).message}`);
      allPassed = false;
    }
  }

  console.log("\n" + "─".repeat(52));

  if (allPassed) {
    console.log("✔  All voices generated.\n");
    console.log("Listen to the files:");
    AGENTS.forEach((a) =>
      console.log(`  public/audio/${RUN_ID}/${a.name}.mp3`)
    );
  } else {
    console.log("✗  One or more voices failed — check the errors above.");
  }

  console.log();
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
