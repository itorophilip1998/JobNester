import "../config/index.js";
import { z } from "zod";
import { db } from "../common/prisma.js";
import { unseal } from "../common/security.js";
import {
  defaultModelForProvider,
  isAiProvider,
  isAllowedAiModel,
  type AiProvider,
  type Settings,
} from "@jobnester/core";

export const resumeResponse = z.object({
  content: z.string().min(1),
  coverLetter: z.string().min(1),
  evidenceIds: z.array(z.string()).min(1),
  method: z.enum(["ai-selected", "rule-ranked"]),
});
export const composeResponse = z.object({
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(20000),
  coverLetter: z.string().min(1).max(50000),
  method: z.enum(["ai-composed", "rule-ranked"]),
});
export const interviewResponse = z.object({
  questions: z.array(z.string()),
  coding: z.string(),
  systemDesign: z.string(),
  answerOutline: z.string(),
});

function resolveSettingsProvider(settings: Settings): AiProvider {
  if (settings.aiProvider && isAiProvider(settings.aiProvider))
    return settings.aiProvider;
  if (settings.geminiModel) return "gemini";
  return "gemini";
}

function resolveSettingsModel(settings: Settings, provider: AiProvider): string {
  const candidate = settings.aiModel || settings.geminiModel || "";
  if (candidate && isAllowedAiModel(provider, candidate)) return candidate;
  return defaultModelForProvider(provider);
}

export async function resolveOwnerAiCreds(): Promise<{
  provider?: string;
  apiKey?: string;
  model?: string;
}> {
  const [owner, integration] = await Promise.all([
    db.owner.findFirst({ select: { settings: true } }),
    db.integration.findUnique({ where: { provider: "llm" } }),
  ]);
  // Migrate legacy gemini Integration rows if present.
  const legacy =
    integration ||
    (await db.integration.findUnique({ where: { provider: "gemini" } }));
  const settings = (owner?.settings || {}) as unknown as Settings;
  let provider = resolveSettingsProvider(settings);
  let model = resolveSettingsModel(settings, provider);
  let apiKey: string | undefined;
  if (legacy?.encryptedTokens) {
    try {
      const sealed = unseal<{
        apiKey?: string;
        provider?: string;
      }>(legacy.encryptedTokens);
      if (sealed.apiKey?.trim()) apiKey = sealed.apiKey.trim();
      if (sealed.provider && isAiProvider(sealed.provider))
        provider = sealed.provider;
    } catch {
      /* ignore corrupt seal */
    }
  }
  if (!isAllowedAiModel(provider, model))
    model = defaultModelForProvider(provider);
  return {
    provider,
    ...(apiKey ? { apiKey } : {}),
    model,
  };
}

export async function ownerAiConfigured(): Promise<boolean> {
  const creds = await resolveOwnerAiCreds();
  if (creds.apiKey) return true;
  try {
    return (await aiCapabilities()).llmConfigured;
  } catch {
    return false;
  }
}

export async function aiRequest<T>(
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
): Promise<T> {
  if (!process.env.AI_SERVICE_TOKEN)
    throw new Error(
      "AI_SERVICE_TOKEN is missing. Start the stack with npm start.",
    );
  const origin = (
    process.env.AI_SERVICE_URL || "http://localhost:8000"
  ).replace(/\/$/, "");
  const creds = await resolveOwnerAiCreds();
  const payload =
    body && typeof body === "object" && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>), ...creds }
      : body;
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.AI_SERVICE_TOKEN}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(55000),
    });
  } catch {
    throw new Error(
      "Python AI service is unavailable. Check npm run status and npm run logs -- ai.",
    );
  }
  if (!response.ok)
    throw new Error(
      `Python AI service returned HTTP ${response.status}. Check its logs; no document was saved.`,
    );
  return schema.parse(await response.json());
}
export async function aiCapabilities(): Promise<{ llmConfigured: boolean }> {
  const response = await fetch(
    `${process.env.AI_SERVICE_URL || "http://localhost:8000"}/health`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (!response.ok) throw new Error("Python AI service is not healthy.");
  return z.object({ llmConfigured: z.boolean() }).parse(await response.json());
}
