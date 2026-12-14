import { resolveAiProviderMode } from "@/lib/config";
import { GeminiAiProvider } from "./gemini-provider";
import { MockAiProvider } from "./mock-provider";
import type { AiExtractionProvider } from "./types";

export function getAiProvider(): AiExtractionProvider {
  const mode = resolveAiProviderMode();
  if (mode === "gemini") {
    return new GeminiAiProvider(process.env.GEMINI_API_KEY!);
  }
  return new MockAiProvider();
}
