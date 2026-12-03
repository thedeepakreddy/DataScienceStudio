import { describe, expect, it } from 'vitest';
import { Type, FunctionCallingConfigMode } from '@google/genai';
import type Anthropic from '@anthropic-ai/sdk';
import { ClaudeCallError, claudeGenerateContent, costOf, fromClaudeMessage, strictSchema, toClaudeRequest } from '../../claudeClient';
import { classifyGeminiError } from '../../geminiHealth';

const message = (content: any[], usage: Partial<Anthropic.Usage> = {}, extra: Partial<Anthropic.Message> = {}): Anthropic.Message => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', stop_sequence: null, content,
  usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...usage } as Anthropic.Usage,
  ...extra,
} as Anthropic.Message);

const planSchema = {
  type: Type.OBJECT, required: ['reply', 'tasks'],
  properties: {
    reply: { type: Type.STRING },
    tasks: { type: Type.ARRAY, minItems: 0, items: { type: Type.OBJECT, required: ['id'], properties: { id: { type: Type.STRING }, n: { type: Type.NUMBER, minimum: 0 } } } },
  },
};

describe('request translation', () => {
  it('caches a long system prompt, keeps thinking low and asks for structured JSON', () => {
    const body = toClaudeRequest({
      contents: 'Plan this.',
      config: { systemInstruction: 'rules '.repeat(500), maxOutputTokens: 1500, responseMimeType: 'application/json', responseSchema: planSchema },
      hints: { cacheSystem: '1h' },
    });
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.max_tokens).toBe(1500 + 1024);
    expect(body.output_config?.effort).toBe('low');
    expect(body.system).toEqual([{ type: 'text', text: 'rules '.repeat(500).trim(), cache_control: { type: 'ephemeral', ttl: '1h' } }]);
    expect(body.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Plan this.' }] }]);
    expect(body.cache_control).toBeUndefined();   // a single question: nothing after the system prompt is worth caching
    const schema: any = body.output_config?.format?.schema;
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.tasks.items.additionalProperties).toBe(false);
    expect(schema.properties.tasks.minItems).toBeUndefined();
    expect(schema.properties.tasks.items.properties.n).toEqual({ type: 'number' });
    // Sampling settings are never sent (they 400 on current models).
    expect(JSON.stringify(body)).not.toMatch(/temperature|top_p/);
  });

  it('leaves a short system prompt uncached and asks for JSON in words when there is no schema', () => {
    const body = toClaudeRequest({ contents: 'x', config: { systemInstruction: 'Be brief.', responseMimeType: 'application/json', temperature: 0.2 } });
    expect(body.system).toBe('Be brief.\nAnswer with one JSON value only, no other text.');
    expect(body.output_config?.format).toBeUndefined();
  });

  it('turns an agent conversation into tool_use / tool_result turns, cached as it grows', () => {
    const body = toClaudeRequest({
      contents: [
        { role: 'user', parts: [{ text: 'Start' }] },
        { role: 'model', parts: [{ functionCall: { name: 'run_check', args: { col: 'age' } } }] },
        { role: 'user', parts: [{ functionResponse: { name: 'run_check', response: { output: { ok: true } } } }] },
      ],
      config: {
        tools: [{ functionDeclarations: [{ name: 'run_check', description: 'Runs it', parameters: { type: Type.OBJECT, properties: { col: { type: Type.STRING } } } }] }],
        toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: ['run_check', 'declare_done'] } },
      },
    });
    expect(body.messages[1]).toEqual({ role: 'assistant', content: [{ type: 'tool_use', id: 'call_1_run_check', name: 'run_check', input: { col: 'age' } }] });
    expect(body.messages[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1_run_check', content: '{"output":{"ok":true}}' }] });
    expect(body.tools?.[0]).toMatchObject({ name: 'run_check', input_schema: { type: 'object', properties: { col: { type: 'string' } } } });
    expect(body.tool_choice).toEqual({ type: 'any' });
    expect(body.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('never forces a tool on models that refuse forced tool use', () => {
    const body = toClaudeRequest({
      contents: 'x',
      config: { tools: [{ functionDeclarations: [{ name: 'a' }] }], toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['a'] } } },
    }, { model: 'claude-sonnet-5-5' });
    expect(body.tool_choice).toEqual({ type: 'auto' });
  });

  it('passes images through and gives more room to higher effort', () => {
    const body = toClaudeRequest({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { text: 'What is this?' }] }], config: { maxOutputTokens: 100 } }, { effort: 'medium' });
    expect(body.messages[0].content).toEqual([{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'What is this?' }]);
    expect(body.max_tokens).toBe(100 + 4096);
    expect(body.output_config?.effort).toBe('medium');
  });

  it('keeps nullable types and drops what structured outputs reject', () => {
    expect(strictSchema({ type: Type.OBJECT, properties: { a: { type: Type.STRING, nullable: true, maxLength: 4 } } }))
      .toEqual({ type: 'object', properties: { a: { type: ['string', 'null'] } }, additionalProperties: false });
  });
});

describe('response translation and cost', () => {
  it('reads text, JSON and tool calls the way the studio expects', () => {
    const r = fromClaudeMessage(message([{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '```json\n{"reply":"hi","tasks":[]}\n```' }]), { json: true });
    expect(JSON.parse(r.text)).toEqual({ reply: 'hi', tasks: [] });
    expect(r.functionCalls).toBeUndefined();
    const t = fromClaudeMessage(message([{ type: 'tool_use', id: 'toolu_1', name: 'declare_done', input: { reason: 'done' } }]));
    expect(t.functionCalls).toEqual([{ id: 'toolu_1', name: 'declare_done', args: { reason: 'done' } }]);
  });

  it('prices a call from the usage Claude reports (Haiku 5.5)', () => {
    // 1,000 fresh input + 6,000 read from the cache + 500 out.
    const c = costOf('claude-haiku-5-5', { input_tokens: 1000, cache_read_input_tokens: 6000, cache_creation_input_tokens: 0, output_tokens: 500 });
    expect(c.usd).toBeCloseTo((1000 * 0.10 + 6000 * 0.01 + 500 * 0.50) / 1e6, 12);
    // Writing to the cache: 1.25× for five minutes, 2× for an hour.
    const w = costOf('claude-haiku-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 3000, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 2000 } } as any);
    expect(w.usd).toBeCloseTo((2000 * 0.10 * 1.25 + 1000 * 0.10 * 2) / 1e6, 12);
    // Past 100,000 prompt tokens the higher price applies to the whole call.
    expect(costOf('claude-haiku-5-5', { input_tokens: 120_000, output_tokens: 0 }).usd).toBeCloseTo(120_000 * 0.50 / 1e6, 12);
    expect(costOf('claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 0 }).usd).toBeCloseTo(4, 9);
  });
});

describe('calls', () => {
  it('sends one request and returns the answer with its cost', async () => {
    const sent: any[] = [];
    const r = await claudeGenerateContent({ apiKey: 'k', create: async b => { sent.push(b); return message([{ type: 'text', text: 'Hello' }]); } }, { contents: 'Hi' });
    expect(sent).toHaveLength(1);
    expect(r.text).toBe('Hello');
    expect(r.usage.usd).toBeCloseTo((100 * 0.10 + 20 * 0.50) / 1e6, 12);
    expect(r.usageMetadata).toEqual({ promptTokenCount: 100, candidatesTokenCount: 20 });
  });

  it('asks once more in plain JSON when a schema is refused', async () => {
    const sent: any[] = [];
    const create = async (b: any) => {
      sent.push(b);
      if (b.output_config?.format) throw new ClaudeCallError(400, 'invalid_request_error', 'output_config.format.schema: unsupported keyword');
      return message([{ type: 'text', text: 'Sure: {"reply":"ok","tasks":[]}' }]);
    };
    const r = await claudeGenerateContent({ apiKey: 'k', create }, { contents: 'x', config: { responseMimeType: 'application/json', responseSchema: planSchema } });
    expect(sent).toHaveLength(2);
    expect(JSON.parse(r.text)).toEqual({ reply: 'ok', tasks: [] });
  });

  it('turns a refusal and an empty balance into errors the router understands', async () => {
    await expect(claudeGenerateContent({ apiKey: 'k', create: async () => message([], {}, { stop_reason: 'refusal' }) }, { contents: 'x' })).rejects.toThrow(/refusal/);
    const broke = new ClaudeCallError(400, 'invalid_request_error', 'insufficient credits: Your credit balance is too low');
    expect(classifyGeminiError(broke)).toBe('billing');
    expect(classifyGeminiError(new ClaudeCallError(401, 'authentication_error', 'invalid x-api-key'))).toBe('bad_key');
    expect(classifyGeminiError(new ClaudeCallError(429, 'rate_limit_error', 'slow down'))).toBe('quota');
  });
});
