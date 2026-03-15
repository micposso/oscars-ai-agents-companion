import { ElevenLabsClient } from "elevenlabs";
import fs from "fs";
import path from "path";

// ─── Voice assignments ────────────────────────────────────────────────────────
// Voice IDs sourced from the ElevenLabs voice library.
// Characteristics chosen to match each agent's personality.
//
//  claude     → "Daniel"   — calm, measured, intellectual British male
//  gpt        → "Dave"     — confident, fast-talking, slightly edgy American male
//  gemini     → "Sarah"    — warm, enthusiastic, conversational female
//  summarizer → "George"   — deep, authoritative, neutral announcer

const VOICE_IDS: Record<string, string> = {
  claude:     "onwK4e9ZLuTAKqWW03F9", // Daniel (British, calm)
  gpt:        "CYw3kZ02Hs0563khs1Fj", // Dave (American, edgy)
  gemini:     "EXAVITQu4vr4xnSDxMaL", // Sarah (warm, conversational)
  summarizer: "JBFqnCBsd6RMkjVDRZzb", // George (deep, authoritative)
};

const MODEL_ID = "eleven_multilingual_v2";

// ─── Client (lazy — reads key at call time) ───────────────────────────────────

function getClient(): ElevenLabsClient {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey || apiKey.startsWith("your_")) {
    throw new Error("ELEVENLABS_API_KEY is not set in .env.local");
  }
  return new ElevenLabsClient({ apiKey });
}

// ─── generateAgentVoice ───────────────────────────────────────────────────────

/**
 * Converts an agent's final argument text to speech using ElevenLabs,
 * saves the audio to /public/audio/{runId}/{agentName}.mp3,
 * and returns the public URL path for the file.
 *
 * @param agentName  "claude" | "gpt" | "gemini" | "summarizer"
 * @param text       The argument text to synthesise
 * @param runId      Unique ID for this debate run (used to namespace the files)
 */
export async function generateAgentVoice(
  agentName: string,
  text: string,
  runId: string
): Promise<string> {
  const voiceId = VOICE_IDS[agentName];
  if (!voiceId) {
    throw new Error(
      `No voice assigned for agent "${agentName}". Valid names: ${Object.keys(VOICE_IDS).join(", ")}`
    );
  }

  const client = getClient();

  // Truncate very long arguments to avoid ElevenLabs character limits
  const safeText = text.length > 5000 ? text.slice(0, 5000) + "…" : text;

  const audioStream = await client.textToSpeech.convertAsStream(voiceId, {
    text: safeText,
    model_id: MODEL_ID,
    voice_settings: {
      stability: 0.5,
      similarity_boost: 0.75,
    },
  });

  // Collect all chunks from the Web ReadableStream via async iteration
  const chunks: Uint8Array[] = [];
  for await (const chunk of audioStream as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  const audioBuffer = Buffer.concat(chunks);

  // Ensure output directory exists and write file
  const outputDir = path.join(process.cwd(), "public", "audio", runId);
  fs.mkdirSync(outputDir, { recursive: true });

  const filePath = path.join(outputDir, `${agentName}.mp3`);
  fs.writeFileSync(filePath, audioBuffer);

  return `/audio/${runId}/${agentName}.mp3`;
}
