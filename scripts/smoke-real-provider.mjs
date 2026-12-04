// Bounded real-provider smoke run (IMP-035). Reads the key from OPENAI_API_KEY (or OPENROUTER_API_KEY with
// SMOKE_PROVIDER=openrouter); the key is never printed. Costs a few cents at most: two ~3K-token requests
// with max_output_tokens 120. Usage: OPENAI_API_KEY=... node scripts/smoke-real-provider.mjs [model]
const provider = process.env.SMOKE_PROVIDER === "openrouter" ? "openrouter" : "openai";
const key = (provider === "openrouter" ? process.env.OPENROUTER_API_KEY : process.env.OPENAI_API_KEY)?.trim();
if (!key) { console.error(`Set ${provider === "openrouter" ? "OPENROUTER_API_KEY" : "OPENAI_API_KEY"} first.`); process.exit(2); }
const base = provider === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
const model = process.argv[2] || process.env.SMOKE_MODEL || (provider === "openrouter" ? "openai/gpt-6-luna" : "gpt-6-luna");
const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };

const probe = await fetch(`${base}/models`, { headers });
check("key accepted by GET /models", probe.ok, `HTTP ${probe.status}`);
if (!probe.ok) process.exit(1);
const ids = ((await probe.json()).data ?? []).map(entry => entry.id);
check(`model listed: ${model}`, ids.includes(model), ids.includes(model) ? "" : "not in the key's model list");

// A shared prefix of roughly 3K tokens so the second request can hit the prompt cache (needs >= 1,024 tokens).
const prefix = Array.from({ length: 220 }, (_, i) => `Passage ${i}: the team reviewed item ${i} and agreed on owner ${i % 7}.`).join("\n");
async function ask(question) {
  const body = { model, input: `${prefix}\n\nQuestion: ${question} Answer in one short sentence.`, max_output_tokens: 120, prompt_cache_key: "smoke-imp-035" };
  const response = await fetch(`${base}/responses`, { method: "POST", headers, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}
for (const [index, question] of ["Who owns item 3?", "Who owns item 10?"].entries()) {
  const { status, json } = await ask(question);
  if (status !== 200) { check(`request ${index + 1}`, false, `HTTP ${status} ${JSON.stringify(json.error ?? json).slice(0, 200)}`); continue; }
  const usage = json.usage ?? {};
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  console.log(`      usage: input ${usage.input_tokens} (cached ${cached}) · output ${usage.output_tokens} · cost ${usage.cost ?? "not reported"}`);
  check(`request ${index + 1} returned usage`, Number.isFinite(usage.input_tokens) && Number.isFinite(usage.output_tokens));
  if (index === 1) console.log(`      cache hit on second request: ${cached > 0 ? "yes" : "no (not guaranteed; note it, not a failure)"}`);
}
console.log("\nDeclared window / price tier in the app: 1,050,000 tokens / 272,000. Compare with the provider model page when it differs.");
process.exit(results.every(Boolean) ? 0 : 1);
