import { MEMO_INPUT_MAX_CHARS } from "./memo-input";

/**
 * Input budget, in serialized characters, for one standard extraction request.
 *
 * Derived from each route's declared context window rather than one global constant. Characters are a
 * conservative proxy: CJK text can cost up to about 1.5 tokens per character, so the budget keeps the
 * worst-case input well under a quarter of the declared window and leaves room for instructions and
 * output. A model that is not listed keeps the original 80,000-character limit. This is a planning
 * budget, not a measured provider limit; calibrate it from recorded usage before raising it.
 */
const DECLARED_WINDOW_TOKENS: Record<string, number> = {
  "gpt-6-luna": 1_050_000,
};
const CHARS_PER_WINDOW_TOKEN_WORST_CASE = 1.5;
const WINDOW_SHARE = 0.15;
const MAX_WINDOW_CHARS = 400_000;

export function memoWindowChars(model: string): number {
  const declared = DECLARED_WINDOW_TOKENS[model.replace(/^openai\//, "")];
  if (!declared) return MEMO_INPUT_MAX_CHARS;
  const budget = Math.floor(declared * WINDOW_SHARE / CHARS_PER_WINDOW_TOKEN_WORST_CASE / 1000) * 1000;
  return Math.min(MAX_WINDOW_CHARS, Math.max(MEMO_INPUT_MAX_CHARS, budget));
}
