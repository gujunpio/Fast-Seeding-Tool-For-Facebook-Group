import type { HttpFetchFn } from "./geminiProvider";
import { sanitizeEditorHtml } from "./htmlSanitizer";
import { buildFinalPrompt } from "./promptBuilder";
import {
  AiProviderError,
  variantsResponseSchema,
  type AiProvider,
  type GenerateVariantsInput,
} from "./types";
import { applyWordReplacementsToHtml } from "./wordReplacements";

export const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";
const APP_TITLE_HEADER = "Recruitment Post Assistant";
const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_INVALID_JSON_RETRIES = 2;

export interface OpenRouterProviderOptions {
  apiKey: string;
  model: string;
  fetchFn?: HttpFetchFn;
  sleepFn?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

interface OpenRouterModelsResponse {
  data?: Array<{
    id?: string;
  }>;
}

interface OpenRouterChatCompletionsResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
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

export class OpenRouterProvider implements AiProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchFn: HttpFetchFn;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(options: OpenRouterProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim();
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private ensureApiKey(): void {
    if (!this.apiKey) {
      throw new AiProviderError("MISSING_API_KEY", "API key is missing");
    }
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      "X-Title": APP_TITLE_HEADER,
      ...extra,
    };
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
          `OpenRouter API error (HTTP ${response.status}): ${bodyText.slice(0, 300)}`,
          response.status,
        );
      }

      return response;
    }
  }

  async testConnection(): Promise<void> {
    this.ensureApiKey();
    await this.requestWithRateLimitBackoff(`${OPENROUTER_API_BASE}/auth/key`, {
      method: "GET",
      headers: this.authHeaders(),
    });
  }

  async listModels(): Promise<string[]> {
    this.ensureApiKey();
    const response = await this.requestWithRateLimitBackoff(
      `${OPENROUTER_API_BASE}/models`,
      {
        method: "GET",
        headers: this.authHeaders(),
      },
    );
    const payload = (await response.json()) as OpenRouterModelsResponse;
    const ids = new Set<string>();
    for (const item of payload.data ?? []) {
      if (item.id && item.id.trim().length > 0) {
        ids.add(item.id.trim());
      }
    }
    return [...ids].sort((a, b) => a.localeCompare(b));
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

    const url = `${OPENROUTER_API_BASE}/chat/completions`;
    const replacements = input.wordReplacements ?? [];

    let useJsonObjectFormat = true;
    let jsonAttempt = 0;

    while (true) {
      const payload: Record<string, unknown> = {
        model: this.model,
        messages: [
          {
            role: "user",
            content: fullPrompt,
          },
        ],
      };

      if (useJsonObjectFormat) {
        payload.response_format = { type: "json_object" };
      }

      if (
        typeof input.temperature === "number" &&
        !Number.isNaN(input.temperature)
      ) {
        payload.temperature = input.temperature;
      }

      let response: Response;
      try {
        response = await this.requestWithRateLimitBackoff(url, {
          method: "POST",
          headers: this.authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
      } catch (err) {
        if (
          useJsonObjectFormat &&
          err instanceof AiProviderError &&
          err.status === 400 &&
          /response_format/i.test(err.message)
        ) {
          useJsonObjectFormat = false;
          continue;
        }
        throw err;
      }

      const parsed = await this.tryParseVariants(response);
      if (parsed) {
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
      const payload =
        (await response.json()) as OpenRouterChatCompletionsResponse;
      const content = payload.choices?.[0]?.message?.content;
      const rawText =
        typeof content === "string"
          ? content.trim()
          : Array.isArray(content)
            ? content
                .map((part) => part.text ?? "")
                .join("")
                .trim()
            : "";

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
