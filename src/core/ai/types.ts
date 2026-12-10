import { z } from "zod";
import type { CreativityLevel, VariantPart } from "../../shared/types";
import type { WordReplacementRule } from "./wordReplacements";

export type { CreativityLevel, VariantPart };

export interface GenerateVariantsInput {
  part: VariantPart;
  text: string;
  count: number;
  level: CreativityLevel;
  prompt: string;
  temperature?: number;
  includeEmoji?: boolean;
  wordReplacements?: ReadonlyArray<WordReplacementRule>;
}

export interface AiProvider {
  testConnection(): Promise<void>;
  listModels(): Promise<string[]>;
  generateVariants(input: GenerateVariantsInput): Promise<string[]>;
}

export const variantsResponseSchema = z.object({
  variants: z.array(z.string().trim().min(1)).min(1),
});

export type AiErrorCode =
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "INVALID_JSON"
  | "NETWORK"
  | "MISSING_MODEL"
  | "MISSING_API_KEY"
  | "API_ERROR";

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;

  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.status = status;
  }
}
