/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's AI through Claude (Anthropic's Messages API, official SDK).
//
// Every AI call in the studio is written for @google/genai (`contents`, `config.systemInstruction`,
// `responseSchema`, `functionDeclarations`) and reads `.text` / `.functionCalls`. This module turns
// exactly that into one Claude request and back, so no call site changes, the way arcClient.ts does
// for ARC. It is built to spend as little as possible:
//   - the system prompt (the same for every user: rules and the capability list) is cached, so later
//     calls read it at a tenth of the input price;
//   - answers that must be JSON use structured outputs, so nothing is spent on retries or prose;
//   - thinking is kept low unless the owner raises it, and every answer has a token ceiling;
//   - each call returns what it cost, worked out from the usage Claude reports.
// Numbers in the answers still come from the engines only; Claude writes plans, words and code.
// Kept free of side effects (and of the server) so it can be tested on its own.
import Anthropic from '@anthropic-ai/sdk';
import { extractJson, toJsonSchema } from './arcClient';

export type ClaudeEffort = 'low' | 'medium' | 'high';

export interface ClaudeConfig {
  apiKey: string;
  /** Default claude-haiku-5-5. */
  model?: string;
  effort?: ClaudeEffort;
  timeoutMs?: number;
  /** An opaque id for the person behind the call (a hash, never an email). */
  userId?: string;
  /** For tests: stands in for client.messages.create. */
  create?: (body: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;
}

/** Hints the studio's own router reads; Gemini and ARC never see them. */
export interface CallHints {
  /** What the call is for ("plan", "code", "narrative" …), for the owner's spending view. */
  feature?: string;
  /** Keep the system prompt cached for an hour (it is shared by every user). */
  cacheSystem?: '5m' | '1h' | false;
  /** Always ask anew (a health check), never answer from the studio's memory of recent answers. */
  fresh?: boolean;
}

export interface ClaudeFunctionCall { id: string; name: string; args: Record<string, unknown> }

/** The parts of a @google/genai response the studio reads, plus what the call cost. */
export interface ClaudeResponse {
  text: string;
  functionCalls: ClaudeFunctionCall[] | undefined;
  usageMetadata: { promptTokenCount: number; candidatesTokenCount: number };
  model: string;
  usage: ClaudeUsage;
}

export interface ClaudeUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Dollars, from the published per-token prices. */
  usd: number;
}

export class ClaudeCallError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(`${status} ${code ? `${code}: ` : ''}${message}`);
    this.name = 'ClaudeCallError';
  }
}

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

/** Prices in dollars per million tokens (Anthropic's pricing page). */
interface Price { input: number; output: number; cacheRead: number; longInput?: number; longOutput?: number; longCacheRead?: number }
export const CLAUDE_PRICES: Record<string, Price> = {
  // Haiku 5.5 has a second, higher price once a prompt passes 100,000 tokens.
  'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01, longInput: 0.50, longOutput: 2.50, longCacheRead: 0.05 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.20 },
};
/** The models the owner may choose between. */
export const CLAUDE_MODELS = Object.keys(CLAUDE_PRICES);
const LONG_PROMPT = 100_000;

/** Models that accept a forced tool call (tool_choice any/tool); the others 400 on it. */
const FORCED_TOOLS_OK = new Set(['claude-haiku-5-5']);

/** What a call cost, from the usage Claude reports (cache writes 1.25×, or 2× for an hour). */
export function costOf(model: string, u: Partial<Anthropic.Usage> | null | undefined): ClaudeUsage {
  const p = CLAUDE_PRICES[model] ?? CLAUDE_PRICES[DEFAULT_CLAUDE_MODEL];
  const input = u?.input_tokens ?? 0;
  const output = u?.output_tokens ?? 0;
  const cacheRead = u?.cache_read_input_tokens ?? 0;
  const cacheWrite = u?.cache_creation_input_tokens ?? 0;
  const long = input + cacheRead + cacheWrite > LONG_PROMPT && p.longInput != null;
  const inPrice = long ? p.longInput! : p.input;
  const outPrice = long ? p.longOutput! : p.output;
  const readPrice = long ? p.longCacheRead! : p.cacheRead;
  const hour = (u as any)?.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMin = Math.max(0, cacheWrite - hour);
  const usd = (input * inPrice + output * outPrice + cacheRead * readPrice + fiveMin * inPrice * 1.25 + hour * inPrice * 2) / 1_000_000;
  return { input, output, cacheRead, cacheWrite, usd };
}

/** Gemini's schema as JSON Schema that structured outputs accept: closed objects, no number or length limits. */
export function strictSchema(schema: any): any {
  const s = toJsonSchema(schema);
  const walk = (node: any): any => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out: any = {};
    for (const [k, v] of Object.entries(node)) {
      if (['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern',
        'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', 'format', 'example', 'default', 'title'].includes(k)) continue;
      if (k === 'properties' && v && typeof v === 'object') out.properties = Object.fromEntries(Object.entries(v).map(([p, x]) => [p, walk(x)]));
      else if (['items', 'anyOf', 'allOf', 'oneOf'].includes(k)) out[k === 'oneOf' ? 'anyOf' : k] = walk(v);
      else if (k !== 'additionalProperties') out[k] = v;
    }
    const isObject = out.type === 'object' || (Array.isArray(out.type) && out.type.includes('object'));
    if (isObject) {
      out.properties ??= {};
      out.additionalProperties = false;
      if (Array.isArray(out.required)) out.required = out.required.filter((r: string) => r in out.properties);
    }
    return out;
  };
  return walk(s);
}

const textOf = (c: any): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map(textOf).join('') : (c?.parts ?? []).map((p: any) => p?.text ?? '').join('');

/** `contents` may be a string, one Content, a list of strings/parts, or a list of Contents. */
function normaliseContents(contents: any): { role: string; parts: any[] }[] {
  if (typeof contents === 'string') return [{ role: 'user', parts: [{ text: contents }] }];
  if (!Array.isArray(contents)) return contents?.parts ? [{ role: contents.role ?? 'user', parts: contents.parts }] : [];
  if (contents.every((c) => typeof c === 'string' || (c && !('parts' in c) && !('role' in c)))) {
    return [{ role: 'user', parts: contents.map((c) => (typeof c === 'string' ? { text: c } : c)) }];
  }
  return contents.map((c) => (typeof c === 'string' ? { role: 'user', parts: [{ text: c }] } : { role: c.role ?? 'user', parts: c.parts ?? [] }));
}

const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);

function mediaBlock(d: any): Anthropic.ContentBlockParam | null {
  const mime = String(d.mimeType ?? d.mime_type ?? '').toLowerCase();
  const data = String(d.data ?? '');
  if (!data) return null;
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime)) {
    return { type: 'image', source: { type: 'base64', media_type: mime as 'image/png', data } };
  }
  if (mime === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  if (mime.startsWith('text/') || mime === 'application/json') {
    return { type: 'text', text: Buffer.from(data, 'base64').toString('utf8') };
  }
  return null;
}

/** A @google/genai generateContent request as a Claude Messages request body. */
export function toClaudeRequest(params: { contents: any; config?: any; hints?: CallHints }, cfg: Pick<ClaudeConfig, 'model' | 'effort' | 'userId'> = {}):
  Anthropic.MessageCreateParamsNonStreaming {
  const config = params.config ?? {};
  const model = cfg.model || DEFAULT_CLAUDE_MODEL;
  const json = String(config.responseMimeType ?? '').toLowerCase() === 'application/json';
  const schema = config.responseJsonSchema ?? config.responseSchema;

  const messages: Anthropic.MessageParam[] = [];
  let n = 0;
  const pending = new Map<string, string[]>();
  for (const turn of normaliseContents(params.contents)) {
    const blocks: Anthropic.ContentBlockParam[] = [];
    if (turn.role === 'model' || turn.role === 'assistant') {
      for (const p of turn.parts) {
        if (p.thought) continue;
        if (typeof p.text === 'string' && p.text) blocks.push({ type: 'text', text: p.text });
        if (p.functionCall) {
          const name = String(p.functionCall.name ?? '');
          const id = safeId(String(p.functionCall.id ?? `call_${++n}_${name}`));
          pending.set(name, [...(pending.get(name) ?? []), id]);
          blocks.push({ type: 'tool_use', id, name, input: p.functionCall.args ?? {} });
        }
      }
      if (blocks.length) messages.push({ role: 'assistant', content: blocks });
      continue;
    }
    for (const p of turn.parts) {
      if (p.thought) continue;
      if (p.functionResponse) {
        const name = String(p.functionResponse.name ?? '');
        const queue = pending.get(name) ?? [];
        const id = safeId(String(p.functionResponse.id ?? queue[0] ?? `call_${++n}_${name}`));
        const at = queue.indexOf(id);
        if (at >= 0) queue.splice(at, 1);
        blocks.push({ type: 'tool_result', tool_use_id: id, content: JSON.stringify(p.functionResponse.response ?? {}) });
      } else if (typeof p.text === 'string') {
        if (p.text) blocks.push({ type: 'text', text: p.text });
      } else if (p.inlineData || p.inline_data) {
        const b = mediaBlock(p.inlineData ?? p.inline_data);
        if (b) blocks.push(b);
      }
    }
    // Tool results first in a user turn (the API wants them before any text).
    blocks.sort((a, b) => Number(b.type === 'tool_result') - Number(a.type === 'tool_result'));
    if (blocks.length) messages.push({ role: 'user', content: blocks });
  }
  if (!messages.length || messages[0].role !== 'user') messages.unshift({ role: 'user', content: 'Go ahead.' });

  let system = textOf(config.systemInstruction).trim();
  if (json && !schema) system = `${system}${system ? '\n' : ''}Answer with one JSON value only, no other text.`;

  const body: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    // The caller's ceiling for the answer, plus room for (low) thinking.
    max_tokens: Math.min(64_000, (Number.isInteger(config.maxOutputTokens) ? config.maxOutputTokens : 2048) + (cfg.effort === 'low' || !cfg.effort ? 1024 : 4096)),
    messages,
    output_config: { effort: cfg.effort ?? 'low' },
  };
  const cache = params.hints?.cacheSystem ?? (system.length >= 2000 ? '5m' : false);
  if (system) body.system = cache ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral', ...(cache === '1h' ? { ttl: '1h' as const } : {}) } }] : system;
  // A conversation (an agent's steps): cache it as it grows, so each step reads the earlier ones.
  if (messages.length > 1) body.cache_control = { type: 'ephemeral' };
  if (json && schema) body.output_config = { ...body.output_config, format: { type: 'json_schema', schema: strictSchema(schema) } };

  const tools = (config.tools ?? []).flatMap((t: any) => t?.functionDeclarations ?? []).map((d: any): Anthropic.Tool => ({
    name: d.name,
    ...(d.description ? { description: d.description } : {}),
    input_schema: toJsonSchema(d.parametersJsonSchema ?? d.parameters ?? { type: 'object', properties: {} }),
  }));
  if (tools.length) {
    body.tools = tools;
    const fcc = config.toolConfig?.functionCallingConfig;
    const mode = String(fcc?.mode ?? 'AUTO').toUpperCase();
    const allowed: string[] = fcc?.allowedFunctionNames ?? [];
    if (mode === 'NONE') body.tool_choice = { type: 'none' };
    else if (mode === 'ANY' && FORCED_TOOLS_OK.has(model)) body.tool_choice = allowed.length === 1 ? { type: 'tool', name: allowed[0] } : { type: 'any' };
    else body.tool_choice = { type: 'auto' };
  }
  if (Array.isArray(config.stopSequences) && config.stopSequences.length) body.stop_sequences = config.stopSequences.slice(0, 4);
  if (cfg.userId) body.metadata = { user_id: cfg.userId };
  return body;
}

/** A Claude answer as the parts of a @google/genai response the studio reads. */
export function fromClaudeMessage(msg: Anthropic.Message, opts: { json?: boolean } = {}): ClaudeResponse {
  let text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('');
  if (opts.json && text) text = extractJson(text);
  const calls = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
    .map(b => ({ id: b.id, name: b.name, args: (b.input ?? {}) as Record<string, unknown> }));
  const usage = costOf(msg.model, msg.usage);
  return {
    text,
    functionCalls: calls.length ? calls : undefined,
    usageMetadata: { promptTokenCount: usage.input + usage.cacheRead + usage.cacheWrite, candidatesTokenCount: usage.output },
    model: msg.model,
    usage,
  };
}

/** A failure in words the studio's error classifier reads (status first, like Gemini's). */
function toCallError(err: any): ClaudeCallError {
  if (err instanceof ClaudeCallError) return err;
  if (err instanceof Anthropic.APIError) {
    const raw = String((err as any)?.error?.error?.message ?? err.message ?? '');
    // "Your credit balance is too low" → the classifier's billing kind.
    const msg = /credit balance/i.test(raw) ? `insufficient credits: ${raw}` : raw;
    return new ClaudeCallError(err.status ?? 0, String((err as any)?.error?.error?.type ?? ''), msg);
  }
  const name = String(err?.name ?? '');
  if (/Timeout/i.test(name)) return new ClaudeCallError(0, 'network', 'Claude timed out');
  return new ClaudeCallError(0, 'network', `Claude is unreachable (${err?.message ?? 'fetch failed'})`);
}

const clients = new Map<string, Anthropic>();
function clientFor(cfg: ClaudeConfig): Anthropic {
  const key = `${cfg.apiKey}|${cfg.timeoutMs ?? 25_000}`;
  let c = clients.get(key);
  if (!c) {
    // One retry at most: the studio's own router moves to the next route rather than wait.
    c = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 1, timeout: cfg.timeoutMs ?? 25_000 });
    if (clients.size > 20) clients.clear();
    clients.set(key, c);
  }
  return c;
}

/** One generateContent call through Claude. */
export async function claudeGenerateContent(cfg: ClaudeConfig, params: { contents: any; config?: any; hints?: CallHints }): Promise<ClaudeResponse> {
  const body = toClaudeRequest(params, cfg);
  const json = String(params.config?.responseMimeType ?? '').toLowerCase() === 'application/json';
  const send = (b: Anthropic.MessageCreateParamsNonStreaming) => (cfg.create ? cfg.create(b) : clientFor(cfg).messages.create(b));
  let msg: Anthropic.Message;
  try {
    msg = await send(body);
  } catch (err: any) {
    const e = toCallError(err);
    // A schema structured outputs can't take: ask once more for plain JSON instead.
    if (e.status === 400 && body.output_config?.format && /schema|output_config|format/i.test(e.message)) {
      const { format, ...rest } = body.output_config;
      void format;
      const plain = { ...body, output_config: rest,
        system: [{ type: 'text' as const, text: `${textOf(params.config?.systemInstruction)}\nAnswer with one JSON value only, matching this JSON Schema: ${JSON.stringify(strictSchema(params.config?.responseJsonSchema ?? params.config?.responseSchema))}` }] };
      try { msg = await send(plain); } catch (err2) { throw toCallError(err2); }
    } else {
      throw e;
    }
  }
  if (msg.stop_reason === 'refusal') throw new ClaudeCallError(400, 'refusal', 'Claude declined this request');
  return fromClaudeMessage(msg, { json });
}

/** Why Claude isn't answering, in words the owner can act on (kinds from classifyGeminiError). */
export function describeClaudeFailure(kind: string): string {
  switch (kind) {
    case 'bad_key':
      return 'Anthropic rejected the Claude API key (revoked or mistyped). Create a new key in the Claude Console and update ANTHROPIC_API_KEY.';
    case 'billing':
      return 'The Claude API account is out of credits. Add credits in the Claude Console (Billing); the other AI routes answer meanwhile.';
    case 'quota':
      return 'Claude is rate limiting this key for now. It recovers on its own; the other AI routes answer meanwhile.';
    case 'model_unavailable':
      return 'This Claude model is not available to the key. Choose another model in the owner dashboard (AI).';
    case 'busy':
      return 'Claude is temporarily overloaded. Try again in a minute.';
    case 'network':
      return 'The server could not reach the Claude API.';
    default:
      return 'Claude returned an unexpected error.';
  }
}
