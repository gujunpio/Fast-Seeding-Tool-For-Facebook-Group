import { describe, expect, it, vi } from "vitest";
import type { HttpFetchFn } from "./geminiProvider";
import { OPENROUTER_API_BASE, OpenRouterProvider } from "./openRouterProvider";
import { DEFAULT_PROMPT_CONTENT } from "./promptBuilder";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OpenRouterProvider", () => {
  it("verifies API key via GET /auth/key with Bearer auth header", async () => {
    const fetchFn: HttpFetchFn = vi.fn(async (url, init) => {
      expect(url).toBe(`${OPENROUTER_API_BASE}/auth/key`);
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        "Bearer sk-or-v1-test",
      );
      return jsonResponse({ data: { label: "ok" } });
    });

    const provider = new OpenRouterProvider({
      apiKey: "sk-or-v1-test",
      model: "",
      fetchFn,
    });
    await provider.testConnection();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("lists OpenRouter models sorted alphabetically", async () => {
    const fetchFn: HttpFetchFn = vi.fn(async (url) => {
      expect(url).toBe(`${OPENROUTER_API_BASE}/models`);
      return jsonResponse({
        data: [
          { id: "google/gemini-2.5-flash" },
          { id: "anthropic/claude-3.5-sonnet" },
        ],
      });
    });

    const provider = new OpenRouterProvider({
      apiKey: "sk-or-v1-test",
      model: "",
      fetchFn,
    });

    expect(await provider.listModels()).toEqual([
      "anthropic/claude-3.5-sonnet",
      "google/gemini-2.5-flash",
    ]);
  });

  it("generates validated variants, sanitizes HTML, and applies word replacements", async () => {
    const fetchFn: HttpFetchFn = vi.fn(async (url) => {
      expect(url).toBe(`${OPENROUTER_API_BASE}/chat/completions`);
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                variants: [
                  "<p><strong>Thu nhập</strong> 12tr + thưởng<script>x()</script></p>",
                ],
              }),
            },
          },
        ],
      });
    });

    const provider = new OpenRouterProvider({
      apiKey: "sk-or-v1-test",
      model: "google/gemini-2.5-flash",
      fetchFn,
    });

    const result = await provider.generateVariants({
      part: "body",
      text: "<p><strong>Thu nhập</strong> 12tr + thưởng</p>",
      count: 1,
      level: "medium",
      prompt: DEFAULT_PROMPT_CONTENT,
      wordReplacements: [
        { originalWord: "Thu nhập", replacementWord: "T.h.u N.h.ậ.p" },
        { originalWord: "Thưởng", replacementWord: "T.h.ư.ở.n.g" },
      ],
    });

    expect(result).toEqual([
      "<p><strong>T.h.u n.h.ậ.p</strong> 12tr + t.h.ư.ở.n.g</p>",
    ]);
  });

  it("retries 429 with backoff and retries invalid JSON up to 2 times", async () => {
    const sleepFn = vi.fn(async () => {});
    let call = 0;
    const fetchFn: HttpFetchFn = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return new Response("Too Many Requests", { status: 429 });
      }
      if (call === 2) {
        return jsonResponse({
          choices: [{ message: { content: "not json" } }],
        });
      }
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({ variants: ["Biến thể hợp lệ"] }),
            },
          },
        ],
      });
    });

    const provider = new OpenRouterProvider({
      apiKey: "sk-or-v1-test",
      model: "deepseek/deepseek-chat",
      fetchFn,
      sleepFn,
    });

    const variants = await provider.generateVariants({
      part: "cta",
      text: "Liên hệ 0912345678",
      count: 1,
      level: "light",
      prompt: DEFAULT_PROMPT_CONTENT,
    });

    expect(variants).toEqual(["Biến thể hợp lệ"]);
    expect(sleepFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
});
