// Minimal client for Groq's OpenAI-compatible chat API with tool calling.
// Plain fetch instead of an SDK: one request shape, nothing hidden.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

export function createGroqLlm({ apiKey, model }) {
  if (!apiKey) return null; // the app still works, the chat just says AI is off

  async function call(body) {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Groq API error ${res.status}`);
      err.status = res.status;
      err.code = data?.error?.code;
      throw err;
    }
    return data.choices[0].message;
  }

  return {
    name: `groq:${model}`,
    /** @returns {Promise<{content: string|null, tool_calls?: object[]}>} */
    async complete({ messages, tools }) {
      const body = { model, messages, temperature: 0.1, max_tokens: 1024 };
      if (tools?.length) Object.assign(body, { tools, tool_choice: 'auto' });
      try {
        return await call(body);
      } catch (err) {
        // Rate limits, server hiccups and the occasional malformed tool call
        // ("tool_use_failed") usually succeed on a second try.
        const retryable = err.status === 429 || err.status >= 500 || err.code === 'tool_use_failed';
        if (!retryable) throw err;
        await new Promise((r) => setTimeout(r, 1000));
        return call(body);
      }
    },
  };
}
