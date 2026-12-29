export type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: Call[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export type Reply = { message: Extract<Message, { role: 'assistant' }>; tokens: number };
export type Model = (messages: Message[], tools: object[]) => Promise<Reply>;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// maxWait is in seconds. The exam waits longer than a live incident should.
export function groq(key: string, model: string, maxWait = 65): Model {
  let next = 0;
  return async (messages, tools) => {
    let offline = 0;
    let waited = 0;
    for (let attempt = 0; ; attempt++) {
      // The free plan allows 10 requests a minute.
      if (next > Date.now()) await pause(next - Date.now());
      next = Date.now() + 6_500;
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', temperature: 0 }),
        signal: AbortSignal.timeout(60_000),
      }).then(async (r) => ({ ok: r.ok, status: r.status, headers: r.headers, raw: await r.text() })).catch((error: Error) => error);
      if (res instanceof Error) {
        // The connection dropped, which says nothing about the AI service. Wait longer each time, up to maxWait in total.
        const wait = Math.min(5 * 2 ** offline, 120);
        offline++;
        waited += wait;
        if (waited > maxWait) throw new Error(`Could not reach the AI service: ${res.message}`);
        attempt--;
        await pause(wait * 1000);
        continue;
      }
      const { raw } = res;
      if (res.ok) {
        const body = JSON.parse(raw) as { choices: { message: Reply['message'] }[]; usage: { total_tokens: number } };
        const { content, tool_calls } = body.choices[0]!.message;
        return { message: { role: 'assistant', content: content ?? null, ...(tool_calls ? { tool_calls } : {}) }, tokens: body.usage.total_tokens };
      }
      // The model wrote a broken tool call. Hand it back as plain words so the agent can ask again.
      if (res.status === 400 && raw.includes('tool_use_failed')) return { message: { role: 'assistant', content: 'My last tool call was not valid.' }, tokens: 0 };
      const detail = raw.slice(0, 300);
      const wait = Number(res.headers.get('retry-after') ?? 2 ** attempt * 2);
      // A daily limit can ask for a very long wait; stop and say so instead.
      if (attempt >= 8 || wait > maxWait || (res.status !== 429 && res.status < 500)) throw new Error(`AI service answered ${res.status}: ${detail}`);
      await pause(wait * 1000 + 250);
    }
  };
}
