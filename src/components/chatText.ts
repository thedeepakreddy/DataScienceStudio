/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The little markdown the chat's replies use, read into blocks the chat draws: paragraphs, bullet
// and numbered lists, **bold** and `code`. Half-written text (the reply appearing) reads safely:
// an unclosed ** or ` stays as plain text.

export type Inline = { kind: 'text' | 'bold' | 'code'; text: string };
export type Block = { kind: 'p'; parts: Inline[] } | { kind: 'ul' | 'ol'; items: Inline[][] };

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const push = (kind: Inline['kind'], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === 'text') last.text += text; else out.push({ kind, text });
  };
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let at = 0;
  for (const m of s.matchAll(re)) {
    push('text', s.slice(at, m.index));
    if (m[1] !== undefined) push('code', m[1]); else push('bold', m[2]);
    at = (m.index ?? 0) + m[0].length;
  }
  push('text', s.slice(at));
  return out;
}

const BULLET = /^\s*[-•*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue;
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : 'p';
    if (kind === 'p') { out.push({ kind: 'p', parts: inline(line.trim()) }); continue; }
    const item = inline(line.replace(kind === 'ul' ? BULLET : NUMBER, '').trim());
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.items.push(item); else out.push({ kind, items: [item] });
  }
  return out;
}

/** A message you sent: in which mode (the chat stores SQL and code with a "[SQL]" / "[Code]" first line). */
export function userMessage(content: string): { mode: 'english' | 'sql' | 'code'; text: string } {
  const m = /^\[(SQL|Code)\]\n/.exec(content);
  if (!m) return { mode: 'english', text: content };
  return { mode: m[1] === 'SQL' ? 'sql' : 'code', text: content.slice(m[0].length) };
}
