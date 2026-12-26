/**
 * One small client for any OpenAI-style chat API. Set one key; the first one found is used:
 * GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY. LLM_MODEL overrides the model.
 */
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type LlmMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type LlmTool = { type: "function"; function: { name: string; description?: string; parameters: unknown } };
export type LlmReply = { text: string; toolCalls: ToolCall[]; tokensIn: number; tokensOut: number; /** Time lost to busy replies and waiting to retry. */ waitedMs: number };

export class LlmError extends Error {}

const PROVIDERS = [
  { name: "Gemini", key: "GEMINI_API_KEY", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-3.5-flash-lite", extra: { reasoning_effort: "low" } },
  { name: "Groq", key: "GROQ_API_KEY", url: "https://api.groq.com/openai/v1/chat/completions", model: "openai/gpt-oss-120b", extra: { reasoning_effort: "low" } },
  { name: "OpenRouter", key: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1/chat/completions", model: "google/gemini-3.5-flash-lite", extra: {} },
];

export function llmConfig() {
  const p = PROVIDERS.find((x) => process.env[x.key]?.trim());
  if (!p) return null;
  return {
    ...p, apiKey: process.env[p.key]!.trim(), model: process.env.LLM_MODEL?.trim() || p.model,
    // LLM_URL points the same code at another server, such as the fake one in the tests.
    url: process.env.LLM_URL?.trim() || p.url,
  };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks the model once. Retries busy or broken replies; LLM_RETRIES is higher for eval runs. */
export async function askModel(messages: LlmMessage[], tools: LlmTool[]): Promise<LlmReply> {
  const c = llmConfig();
  if (!c) throw new LlmError("No model key is set.");
  const retries = Number(process.env.LLM_RETRIES ?? 1);
  let problem = "";
  const began = Date.now();
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await pause(Math.min(1500 * 2 ** (attempt - 1), 30_000));
    const waitedMs = Date.now() - began;
    let res: Response;
    try {
      res = await fetch(c.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.apiKey}` },
        body: JSON.stringify({ model: c.model, messages, tools, tool_choice: "auto", ...c.extra }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      problem = `${c.name} did not answer: ${(e as Error).name}`;
      continue;
    }
    if (!res.ok) {
      problem = `${c.name} returned ${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (res.status === 429 || res.status >= 500) continue;
      break;
    }
    const data = await res.json().catch(() => null);
    const m = data?.choices?.[0]?.message;
    if (!m || (!m.content && !m.tool_calls?.length)) {
      problem = `${c.name} sent an empty reply`;
      continue;
    }
    return {
      text: m.content ?? "",
      // Kept whole, because Gemini needs the thought signature inside each call sent back unchanged.
      toolCalls: m.tool_calls ?? [],
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: Math.max(data.usage?.completion_tokens ?? 0, (data.usage?.total_tokens ?? 0) - (data.usage?.prompt_tokens ?? 0)),
      waitedMs,
    };
  }
  throw new LlmError(problem);
}
