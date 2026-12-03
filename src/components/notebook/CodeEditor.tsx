/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The notebook's code editor (CodeMirror 6): Python, R and SQL with real highlighting,
// completions from the running kernel (names, methods, columns) plus the project's tables and
// columns, the kernel's help on hover or Shift+Tab, Jupyter keys, and the failing line marked.
import React, { useEffect, useRef } from 'react';
import { Compartment, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration, EditorView, drawSelection, highlightActiveLine, highlightSpecialChars, hoverTooltip, keymap, lineNumbers, placeholder as placeholderExt,
  type DecorationSet, type Tooltip,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentLess, indentWithTab, toggleComment } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { python } from '@codemirror/lang-python';
import { sql, PostgreSQL } from '@codemirror/lang-sql';
import { r } from '@codemirror/legacy-modes/mode/r';
import { tags as t } from '@lezer/highlight';

export type EditorLanguage = 'python' | 'r' | 'sql';

export interface EditorKernel {
  complete?: (code: string, cursor: number) => Promise<{ matches: Array<{ text: string; type?: string | null }>; from: number; to: number }>;
  inspect?: (code: string, cursor: number) => Promise<{ found: boolean; text: string }>;
}

export interface CodeEditorProps {
  value: string;
  onChange: (code: string) => void;
  language: EditorLanguage;
  /** Tables in the project, with their columns: completed inside studio.table("…") and in SQL. */
  tables?: Record<string, string[]>;
  kernel?: EditorKernel;
  /** Shift+Enter (run and move on), Mod+Enter (run here), Alt+Enter (run and add a cell below). */
  onRun?: (then: 'next' | 'stay' | 'insert') => void;
  /** Escape: leave the editor (the notebook's command mode). */
  onEscape?: () => void;
  onFocus?: () => void;
  /** "/" typed into an empty cell: the insert menu. */
  onSlash?: () => void;
  /** 1-based line the last error points at. */
  errorLine?: number | null;
  placeholder?: string;
  label?: string;
  id?: string;
  readOnly?: boolean;
}

// Colours from the studio's own palette, so light and dark both follow the system.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--code-keyword)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--code-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--code-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--label-3)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'var(--code-function)' },
  { tag: [t.className, t.definition(t.className), t.typeName], color: 'var(--code-type)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--code-property)' },
  { tag: [t.self, t.special(t.variableName)], color: 'var(--code-keyword)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--label-2)' },
]);

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--label)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65', overflow: 'auto' },
  '.cm-content': { padding: '14px 0', caretColor: 'var(--blue)' },
  '.cm-line': { padding: '0 18px 0 6px' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'var(--label-3)', paddingLeft: '8px' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '22px', fontSize: '11px', paddingTop: '1px' },
  '.cm-foldGutter .cm-gutterElement': { width: '12px', color: 'var(--label-3)' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine': { backgroundColor: 'var(--well)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--blue)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--blue) 22%, transparent) !important' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--blue) 16%, transparent)', outline: 'none' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--yellow) 18%, transparent)' },
  '.cm-placeholder': { color: 'var(--label-3)' },
  '.cm-error-line': { backgroundColor: 'color-mix(in srgb, var(--red) 9%, transparent)', boxShadow: 'inset 3px 0 0 var(--red)' },
  '.cm-tooltip': { border: 'none', backgroundColor: 'var(--raised)', borderRadius: '12px', boxShadow: '0 12px 40px rgba(0,0,0,0.18), 0 0 0 0.5px var(--separator-strong)', overflow: 'hidden' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', fontSize: '12.5px', maxHeight: '16em', padding: '4px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', borderRadius: '7px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--blue)', color: '#fff' },
  '.cm-completionDetail': { fontStyle: 'normal', opacity: '0.6', marginLeft: '10px', fontFamily: 'var(--font-sans, system-ui)', fontSize: '11px' },
  '.cm-completionIcon': { opacity: '0.55', width: '1.1em', paddingRight: '6px' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '.cm-help': { maxWidth: 'min(560px, 86vw)', maxHeight: '320px', overflow: 'auto', padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '12px', lineHeight: '1.55', whiteSpace: 'pre-wrap', color: 'var(--label)' },
  '.cm-help-name': { display: 'block', fontFamily: 'var(--font-sans, system-ui)', fontWeight: '600', fontSize: '12px', color: 'var(--label-2)', marginBottom: '6px' },
});

// ---- the failing line ----
const setError = StateEffect.define<number | null>();
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setError)) {
        const n = e.value;
        if (!n || n < 1 || n > tr.state.doc.lines) return Decoration.none;
        return Decoration.set([Decoration.line({ class: 'cm-error-line' }).range(tr.state.doc.line(n).from)]);
      }
    }
    return tr.docChanged ? Decoration.none : deco.map(tr.changes);
  },
  provide: f => EditorView.decorations.from(f),
});

/** What kind a kernel completion is, in CodeMirror's words (for its small icon). */
const KIND: Record<string, string> = { function: 'function', method: 'method', class: 'class', module: 'namespace', instance: 'variable', statement: 'variable', keyword: 'keyword', path: 'text', param: 'variable', property: 'property' };

/** Inside studio.table("…"), studio::table("…"), studio.history("…") and friends: the project's table names. */
const TABLE_CALL = /studio(?:\.|::)(?:table|history|run|save)\(\s*(?:[^,()]*,\s*)?(["'])([\w .-]*)$/;

function tableSource(tables: () => Record<string, string[]>) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const m = TABLE_CALL.exec(before);
    if (m) {
      return {
        from: ctx.pos - m[2].length,
        options: Object.entries(tables()).map(([name, cols]) => ({ label: name, type: 'class', detail: `${cols.length} columns` })),
        validFor: /^[\w .-]*$/,
      };
    }
    // df["…"] / df$… : the columns of every table in the project (the kernel adds the frame's own).
    const col = /\[\s*(["'])([\w .-]*)$/.exec(before) || /\$([\w.]*)$/.exec(before);
    if (col) {
      const typed = col[col.length - 1];
      const seen = new Set<string>();
      const options: Completion[] = [];
      for (const [table, cols] of Object.entries(tables())) for (const c of cols) if (!seen.has(c)) { seen.add(c); options.push({ label: c, type: 'property', detail: table }); }
      return options.length ? { from: ctx.pos - typed.length, options, validFor: /^[\w .-]*$/ } : null;
    }
    return null;
  };
}

function kernelSource(kernel: () => EditorKernel | undefined) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const k = kernel();
    if (!k?.complete) return null;
    const word = ctx.matchBefore(/[\w.$]*/);
    // Ask when there's something typed (or after a dot), or when asked with Ctrl+Space.
    if (!ctx.explicit && (!word || (word.from === word.to) || !/[\w.$]/.test(ctx.state.sliceDoc(ctx.pos - 1, ctx.pos)))) return null;
    const code = ctx.state.doc.toString();
    try {
      const res = await k.complete(code, ctx.pos);
      if (ctx.aborted || !res.matches.length) return null;
      const from = Math.min(res.from, ctx.pos);
      return {
        from,
        options: res.matches.slice(0, 150).map((m, i) => ({ label: m.text, type: KIND[m.type ?? ''] ?? 'variable', detail: m.type && m.type !== '<unknown>' ? m.type : undefined, boost: -i / 1000 })),
        validFor: /^[\w]*$/,
      };
    } catch { return null; }
  };
}

function helpTooltip(kernel: () => EditorKernel | undefined) {
  return hoverTooltip(async (view, pos): Promise<Tooltip | null> => {
    const k = kernel();
    if (!k?.inspect) return null;
    const { from, to, text } = view.state.doc.lineAt(pos);
    let s = pos - from, e = pos - from;
    while (s > 0 && /[\w.]/.test(text[s - 1])) s--;
    while (e < text.length && /\w/.test(text[e])) e++;
    if (s === e || !/[A-Za-z_]/.test(text[s] ?? '')) return null;
    try {
      const res = await k.inspect(view.state.doc.toString(), from + e);
      if (!res.found || !res.text.trim()) return null;
      return { pos: from + s, end: Math.min(to, from + e), above: true, create: () => helpDom(text.slice(s, e), res.text) };
    } catch { return null; }
  }, { hoverTime: 650 });
}

function helpDom(name: string, body: string) {
  const dom = document.createElement('div');
  dom.className = 'cm-help';
  const head = document.createElement('span');
  head.className = 'cm-help-name';
  head.textContent = name;
  dom.append(head, document.createTextNode(body.trim().slice(0, 4000)));
  return { dom };
}

/** Shift+Tab after a name: its help (as in Jupyter); anywhere else it un-indents. */
function helpAtCursor(kernel: () => EditorKernel | undefined) {
  return (view: EditorView) => {
    const k = kernel();
    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const word = /[\w.]+\(?$/.exec(before);
    if (!k?.inspect || !word) return indentLess(view);
    void k.inspect(view.state.doc.toString(), pos - (before.endsWith('(') ? 1 : 0)).then(res => {
      if (!res.found) return;
      const tip = document.createElement('div');
      tip.setAttribute('role', 'tooltip');
      const { dom } = helpDom(word[0].replace(/\($/, ''), res.text);
      const rect = view.coordsAtPos(pos);
      if (!rect) return;
      Object.assign(dom.style, { position: 'fixed', left: `${Math.min(rect.left, window.innerWidth - 580)}px`, top: `${rect.bottom + 6}px`, zIndex: '95', background: 'var(--raised)', borderRadius: '12px', boxShadow: '0 12px 40px rgba(0,0,0,0.18), 0 0 0 0.5px var(--separator-strong)' });
      document.body.append(dom);
      const close = () => { dom.remove(); window.removeEventListener('keydown', close, true); window.removeEventListener('mousedown', close, true); };
      setTimeout(() => { window.addEventListener('keydown', close, true); window.addEventListener('mousedown', close, true); }, 0);
    });
    return true;
  };
}

function languageExt(language: EditorLanguage, tables: Record<string, string[]>): Extension {
  if (language === 'python') return python();
  if (language === 'r') return StreamLanguage.define(r);
  return sql({ dialect: PostgreSQL, schema: tables, upperCaseKeywords: true });
}

export default function CodeEditor(props: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const lang = useRef(new Compartment());
  const editable = useRef(new Compartment());

  useEffect(() => {
    const p = latest.current;
    const run = (then: 'next' | 'stay' | 'insert') => () => { latest.current.onRun?.(then); return true; };
    const sources = p.language === 'sql' ? [] : [tableSource(() => latest.current.tables ?? {}), kernelSource(() => latest.current.kernel)];
    const state = EditorState.create({
      doc: p.value,
      extensions: [
        lineNumbers(), foldGutter({ openText: '⌄', closedText: '›' }), highlightSpecialChars(), history(), drawSelection(),
        indentOnInput(), bracketMatching(), closeBrackets(), highlightActiveLine(), highlightSelectionMatches(),
        syntaxHighlighting(highlight), theme, errorField, EditorState.tabSize.of(4),
        lang.current.of(languageExt(p.language, p.tables ?? {})),
        editable.current.of([EditorView.editable.of(!p.readOnly), EditorState.readOnly.of(!!p.readOnly)]),
        autocompletion({ override: sources.length ? sources : undefined, activateOnTyping: true, maxRenderedOptions: 80, icons: true }),
        p.language === 'sql' ? [] : helpTooltip(() => latest.current.kernel),
        placeholderExt(p.placeholder ?? ''),
        keymap.of([
          { key: 'Shift-Enter', run: run('next') }, { key: 'Mod-Enter', run: run('stay') }, { key: 'Alt-Enter', run: run('insert') },
          { key: 'Escape', run: () => { if (!latest.current.onEscape) return false; latest.current.onEscape(); view.current?.contentDOM.blur(); return true; } },
          { key: 'Shift-Tab', run: helpAtCursor(() => latest.current.kernel) },
          { key: 'Mod-/', run: toggleComment },
          ...closeBracketsKeymap, ...completionKeymap, indentWithTab, ...searchKeymap, ...foldKeymap, ...historyKeymap, ...defaultKeymap,
        ]),
        EditorView.inputHandler.of((_v, _from, _to, text) => {
          if (text === '/' && latest.current.onSlash && view.current && view.current.state.doc.length === 0) { latest.current.onSlash(); return true; }
          return false;
        }),
        EditorView.updateListener.of(u => {
          if (u.docChanged) latest.current.onChange(u.state.doc.toString());
          if (u.focusChanged && u.view.hasFocus) latest.current.onFocus?.();
        }),
        EditorView.contentAttributes.of({ 'aria-label': p.label ?? 'Code', ...(p.id ? { id: p.id } : {}), 'data-code-editor': 'true' }),
      ],
    });
    const v = new EditorView({ state, parent: host.current! });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
    // The editor is made once; changes below are sent to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Code changed from outside (an agent, a teammate, a fix): replace it, keeping the cursor where it can.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const now = v.state.doc.toString();
    if (now === props.value) return;
    const head = Math.min(v.state.selection.main.head, props.value.length);
    v.dispatch({ changes: { from: 0, to: now.length, insert: props.value }, selection: { anchor: head } });
  }, [props.value]);

  const tablesKey = JSON.stringify(props.tables ?? {});
  useEffect(() => {
    view.current?.dispatch({ effects: lang.current.reconfigure(languageExt(props.language, props.tables ?? {})) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.language, props.language === 'sql' ? tablesKey : '']);

  useEffect(() => {
    view.current?.dispatch({ effects: editable.current.reconfigure([EditorView.editable.of(!props.readOnly), EditorState.readOnly.of(!!props.readOnly)]) });
  }, [props.readOnly]);

  useEffect(() => { view.current?.dispatch({ effects: setError.of(props.errorLine ?? null) }); }, [props.errorLine]);

  return <div ref={host} className="code-editor min-w-0" />;
}

/** Puts the cursor in a cell's editor (command mode → edit mode, a new cell, a jump from the outline). */
export function focusEditor(container: Element | null, where: 'start' | 'end' = 'end') {
  const el = container?.querySelector('.cm-content') as HTMLElement | null;
  if (!el) return;
  const v = EditorView.findFromDOM(el);
  if (!v) { el.focus(); return; }
  v.focus();
  v.dispatch({ selection: { anchor: where === 'start' ? 0 : v.state.doc.length } });
}

/** Inserts text at the cursor of the editor inside `container` (the variables panel, "Chart this"). */
export function insertAtCursor(container: Element | null, text: string) {
  const el = container?.querySelector('.cm-content') as HTMLElement | null;
  const v = el ? EditorView.findFromDOM(el) : null;
  if (!v) return false;
  const { from, to } = v.state.selection.main;
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
  v.focus();
  return true;
}
