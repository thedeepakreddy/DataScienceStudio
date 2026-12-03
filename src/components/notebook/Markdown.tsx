/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import { parseMarkdown, type Block, type Inline } from '../../notebook/markdown';

function Inlines({ c }: { c: Inline[] }) {
  return <>{c.map((x, i) =>
    x.t === 'text' ? <React.Fragment key={i}>{x.v}</React.Fragment>
    : x.t === 'b' ? <b key={i} className="text-label font-semibold"><Inlines c={x.c} /></b>
    : x.t === 'i' ? <em key={i}><Inlines c={x.c} /></em>
    : x.t === 'code' ? <code key={i} className="font-mono text-[0.88em] bg-fill rounded-md px-1.5 py-0.5">{x.v}</code>
    : <a key={i} href={x.href} target="_blank" rel="noopener noreferrer" className="text-blue underline underline-offset-2" onClick={e => e.stopPropagation()}><Inlines c={x.c} /></a>)}</>;
}

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case 'h': { const Tag = `h${b.level}` as 'h1'; return <Tag><Inlines c={b.c} /></Tag>; }
    case 'p': return <p className="whitespace-pre-wrap"><Inlines c={b.c} /></p>;
    case 'ul': return <ul>{b.items.map((it, i) => <li key={i}><Inlines c={it} /></li>)}</ul>;
    case 'ol': return <ol start={b.start}>{b.items.map((it, i) => <li key={i}><Inlines c={it} /></li>)}</ol>;
    case 'quote': return <blockquote className="whitespace-pre-wrap"><Inlines c={b.c} /></blockquote>;
    case 'pre': return <pre><code>{b.v}</code></pre>;
    case 'hr': return <hr />;
    case 'table': return (
      <div className="overflow-x-auto"><table>
        <thead><tr>{b.head.map((h, i) => <th key={i}><Inlines c={h} /></th>)}</tr></thead>
        <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><Inlines c={c} /></td>)}</tr>)}</tbody>
      </table></div>
    );
  }
}

/** A text cell's Markdown, drawn safely (no HTML from the cell is ever used). */
export default function Markdown({ source }: { source: string }) {
  return <>{parseMarkdown(source).map((b, i) => <BlockView key={i} b={b} />)}</>;
}
