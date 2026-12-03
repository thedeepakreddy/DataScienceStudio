/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Markdown for notebook text cells: the parts people use in Jupyter (headings, bold, italics,
// inline code, links, bullet and numbered lists, quotes, code blocks, tables and rules). Parsed
// into plain data and drawn by React, so nothing in a cell can inject HTML or script.

export type Inline =
  | { t: 'text'; v: string } | { t: 'b'; c: Inline[] } | { t: 'i'; c: Inline[] }
  | { t: 'code'; v: string } | { t: 'link'; href: string; c: Inline[] };

export type Block =
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: 'p'; c: Inline[] }
  | { t: 'ul' | 'ol'; items: Inline[][]; start?: number }
  | { t: 'quote'; c: Inline[] }
  | { t: 'pre'; lang: string; v: string }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' };

/** Only web and mail links; anything else (javascript:, data:) stays text. */
export const safeHref = (href: string) => (/^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : null);

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => { if (text) { out.push({ t: 'text', v: text }); text = ''; } };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^`([^`]+)`/))) { flush(); out.push({ t: 'code', v: m[1] }); i += m[0].length; continue; }
    if ((m = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/))) {
      const href = safeHref(m[2]);
      flush();
      out.push(href ? { t: 'link', href, c: parseInline(m[1]) } : { t: 'text', v: m[1] });
      i += m[0].length; continue;
    }
    if ((m = rest.match(/^(\*\*|__)(\S|\S.*?\S)\1/))) { flush(); out.push({ t: 'b', c: parseInline(m[2]) }); i += m[0].length; continue; }
    if ((m = rest.match(/^(\*|_)(\S|\S.*?\S)\1(?![\w*])/)) && !(m[1] === '_' && /\w/.test(s[i - 1] ?? ''))) {
      flush(); out.push({ t: 'i', c: parseInline(m[2]) }); i += m[0].length; continue;
    }
    if ((m = rest.match(/^https?:\/\/[^\s<>()]+[^\s<>().,;:!?]/))) { flush(); out.push({ t: 'link', href: m[0], c: [{ t: 'text', v: m[0] }] }); i += m[0].length; continue; }
    text += s[i]; i++;
  }
  flush();
  return out;
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => parseInline(c.trim()));

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => { if (para.length) { blocks.push({ t: 'p', c: parseInline(para.join('\n')) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^\s*(```|~~~)\s*([\w+-]*)\s*$/))) {
      endPara();
      const fence = m[1], body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) body.push(lines[i]);
      blocks.push({ t: 'pre', lang: m[2], v: body.join('\n') });
      continue;
    }
    if (!line.trim()) { endPara(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) { endPara(); blocks.push({ t: 'h', level: m[1].length as 1, c: parseInline(m[2]) }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { endPara(); blocks.push({ t: 'hr' }); continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      endPara();
      const head = cells(line), rows: Inline[][][] = [];
      for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      blocks.push({ t: 'table', head, rows });
      continue;
    }
    if ((m = line.match(/^\s*>\s?(.*)$/))) {
      endPara();
      const body = [m[1]];
      while (i + 1 < lines.length && (m = lines[i + 1].match(/^\s*>\s?(.*)$/))) { body.push(m[1]); i++; }
      blocks.push({ t: 'quote', c: parseInline(body.join('\n')) });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/, numbered = /^\s*(\d+)[.)]\s+(.*)$/;
    if (bullet.test(line) || numbered.test(line)) {
      endPara();
      const ordered = numbered.test(line);
      const re = ordered ? numbered : bullet;
      const items: Inline[][] = [];
      const start = ordered ? Number(line.match(numbered)![1]) : undefined;
      for (; i < lines.length && re.test(lines[i]); i++) {
        const mm = lines[i].match(re)!;
        items.push(parseInline(ordered ? mm[2] : mm[1]));
      }
      i--;
      blocks.push({ t: ordered ? 'ol' : 'ul', items, ...(ordered && start !== 1 ? { start } : {}) });
      continue;
    }
    para.push(line);
  }
  endPara();
  return blocks;
}
