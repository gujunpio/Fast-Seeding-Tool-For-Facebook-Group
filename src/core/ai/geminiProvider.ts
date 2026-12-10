import { sanitizeEditorHtml } from "./htmlSanitizer";
import { buildFinalPrompt } from "./promptBuilder";
import {
  AiProviderError,
  variantsResponseSchema,
  type AiProvider,
  type GenerateVariantsInput,
} from "./types";
import { applyWordReplacementsToHtml } from "./wordReplacements";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_INVALID_JSON_RETRIES = 2;

export type HttpFetchFn = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  fetchFn?: HttpFetchFn;
  sleepFn?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

interface GeminiModelsResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
  nextPageToken?: string;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function parseRetryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (!Number.isNaN(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 15_000);
    }
  }
  return 1000 * 2 ** attempt;
}

async function fetchWithTimeout(
  fetchFn: HttpFetchFn,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new AiProviderError(
        "TIMEOUT",
        `Request timed out after ${timeoutMs}ms`,
      );
    }
    throw new AiProviderError(
      "NETWORK",
      err instanceof Error ? err.message : String(err),
    );
  } finally {
    clearTimeout(timer);
  }
}

export class GeminiProvider implements AiProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchFn: HttpFetchFn;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim().replace(/^models\//, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private ensureApiKey(): void {
    if (!this.apiKey) {
      throw new AiProviderError("MISSING_API_KEY", "API key is missing");
    }
  }

  private async requestWithRateLimitBackoff(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    let attempt = 0;
    while (true) {
      const response = await fetchWithTimeout(
        this.fetchFn,
        url,
        init,
        this.timeoutMs,
      );

      if (response.status === 401 || response.status === 403) {
        throw new AiProviderError(
          "UNAUTHORIZED",
          `Authentication failed (HTTP ${response.status})`,
          response.status,
        );
      }

      if (response.status === 429) {
        if (attempt >= MAX_RATE_LIMIT_RETRIES) {
          throw new AiProviderError(
            "RATE_LIMITED",
            "Rate limit exceeded (HTTP 429)",
            429,
          );
        }
        const delayMs = parseRetryDelayMs(response, attempt);
        await this.sleepFn(delayMs);
        attempt += 1;
        continue;
      }

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new AiProviderError(
          "API_ERROR",
          `Gemini API error (HTTP ${response.status}): ${bodyText.slice(0, 300)}`,
          response.status,
        );
      }

      return response;
    }
  }

  async testConnection(): Promise<void> {
    this.ensureApiKey();
    await this.requestWithRateLimitBackoff(
      `${GEMINI_API_BASE}/models?pageSize=1`,
      {
        method: "GET",
        headers: {
          "x-goog-api-key": this.apiKey,
        },
      },
    );
  }

  async listModels(): Promise<string[]> {
    this.ensureApiKey();
    const collected = new Set<string>();
    let pageToken: string | undefined;

    for (let page = 0; page < 10; page += 1) {
      const params = new URLSearchParams({ pageSize: "1000" });
      if (pageToken) {
        params.set("pageToken", pageToken);
      }
      const response = await this.requestWithRateLimitBackoff(
        `${GEMINI_API_BASE}/models?${params.toString()}`,
        {
          method: "GET",
          headers: {
            "x-goog-api-key": this.apiKey,
          },
        },
      );
      const payload = (await response.json()) as GeminiModelsResponse;
      for (const model of payload.models ?? []) {
        const methods = model.supportedGenerationMethods ?? [];
        if (
          model.name &&
          methods.includes("generateContent")
        ) {
          collected.add(model.name.replace(/^models\//, ""));
        }
      }
      if (!payload.nextPageToken) {
        break;
      }
      pageToken = payload.nextPageToken;
    }

    return [...collected].sort((a, b) => a.localeCompare(b));
  }

  async generateVariants(input: GenerateVariantsInput): Promise<string[]> {
    this.ensureApiKey();
    if (!this.model) {
      throw new AiProviderError("MISSING_MODEL", "Model name is required");
    }

    const fullPrompt = buildFinalPrompt({
      template: input.prompt,
      count: input.count,
      part: input.part,
      level: input.level,
      text: input.text,
      includeEmoji: input.includeEmoji,
      wordReplacements: input.wordReplacements,
    });

    const generationConfig: Record<string, unknown> = {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          variants: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
        required: ["variants"],
      },
    };

    if (typeof input.temperature === "number" && !Number.isNaN(input.temperature)) {
      generationConfig.temperature = input.temperature;
    }

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(this.model)}:generateContent`;
    const body = JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: fullPrompt }],
        },
      ],
      generationConfig,
    });

    let jsonAttempt = 0;

    while (true) {
      const response = await this.requestWithRateLimitBackoff(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body,
      });

      const parsed = await this.tryParseVariants(response);
      if (parsed) {
        const replacements = input.wordReplacements ?? [];
        return parsed
          .slice(0, input.count)
          .map((item) =>
            replacements.length > 0
              ? applyWordReplacementsToHtml(item, replacements)
              : item,
          );
      }

      if (jsonAttempt >= MAX_INVALID_JSON_RETRIES) {
        throw new AiProviderError(
          "INVALID_JSON",
          "Model returned invalid JSON after maximum retries",
        );
      }

      jsonAttempt += 1;
    }
  }

  private async tryParseVariants(
    response: Response,
  ): Promise<string[] | null> {
    try {
      const payload = (await response.json()) as GeminiGenerateContentResponse;
      const rawText = payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("")
        .trim();

      if (!rawText) {
        return null;
      }

      const jsonText = stripJsonCodeFence(rawText);
      const parsedJson: unknown = JSON.parse(jsonText);
      const validated = variantsResponseSchema.safeParse(parsedJson);
      if (!validated.success) {
        return null;
      }

      const sanitized = validated.data.variants
        .map((item) => sanitizeEditorHtml(item))
        .filter((item) => item.length > 0);

      return sanitized.length > 0 ? sanitized : null;
    } catch {
      return null;
    }
  }
}
