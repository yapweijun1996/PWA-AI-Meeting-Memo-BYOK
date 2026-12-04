/**
 * Declared context windows, in tokens, for the memo models this app routes to. Single source for the
 * standard-memo input budget and for the Pi request ceiling.
 *
 * Source: the OpenAI model pages for gpt-6-luna and gpt-6.1-sol, read 2026-12-04, list a 1,050,000 token
 * context window (maximum input 922,000) for both; prompts above 272K input tokens are billed at a
 * higher rate. The declared window is metadata, not a measured limit. A model that is not listed has an
 * unknown window and must be treated conservatively by callers.
 */
const DECLARED_WINDOW_TOKENS: Readonly<Record<string, number>> = {
  "gpt-6-luna": 1_050_000,
  "gpt-6.1-sol": 1_050_000,
};

/**
 * Input size above which the provider bills the whole request at a higher rate (2x input and cache
 * rates, 1.5x output for gpt-6-luna and gpt-6.1-sol, per the same OpenAI model pages). Unknown models
 * have no declared tier.
 */
const LONG_CONTEXT_PRICE_TIER_TOKENS: Readonly<Record<string, number>> = {
  "gpt-6-luna": 272_000,
  "gpt-6.1-sol": 272_000,
};

/** Accepts a bare OpenAI id or an OpenRouter id with the `openai/` prefix, any letter case. */
export const normalizeModelId = (model: string) => model.trim().toLowerCase().replace(/^openai\//, "");

export const declaredWindowTokens = (model: string): number | undefined => DECLARED_WINDOW_TOKENS[normalizeModelId(model)];
export const knownWindowModels = () => Object.keys(DECLARED_WINDOW_TOKENS);

export const longContextPriceTierTokens = (model: string): number | undefined => LONG_CONTEXT_PRICE_TIER_TOKENS[normalizeModelId(model)];
