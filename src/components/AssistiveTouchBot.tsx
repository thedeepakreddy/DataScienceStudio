/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Ask AI: the floating button and the chat with the agent team. The button can be dragged and
// snaps to the nearest edge. The chat opens beside it on a computer (and can be dragged by its top
// bar or made bigger), and as a full-height sheet from the bottom on a phone. Every request goes to
// the orchestrator, which plans the steps; the run card shows the agents doing them on the page.
// The AI writes the plan and the words; every number comes from the studio's engines.
import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence, useMotionValue, useDragControls, animate } from 'motion/react';
import type { OrbState } from 'thinking-orbs';
import Orb from './Orb';
import AiIcon from './AiIcon';
import ChatRunCard from './ChatRunCard';
import { Icon, type IconName } from './icons/Icon';
import { blocks, userMessage, type Inline } from './chatText';
import { smallTalk, startLine, wrapUp } from '../swarm/chatTone';
import type { useSwarm } from '../swarm/useSwarm';
import type { SwarmRun } from '../swarm/runtime';
import { CAPABILITIES } from '../swarm/catalog';

type Swarm = ReturnType<typeof useSwarm>;

interface AssistiveTouchBotProps {
  /** The agent team. Every request in the chat goes to its orchestrator. */
  swarm: Swarm;
  /** Returns the data to the version a run started from. */
  onUndoAll: (versionId: string) => void;
  /** Opens the Agents panel with the task map, messages and incidents. */
  onOpenDetails: () => void;
  /** The open dataset, named on the chat's first page. */
  dataset?: { name: string; rows: number } | null;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  /** The agent run started for this request, kept up to date while it works. */
  runId?: string;
  run?: SwarmRun;
  /** Why a plan couldn't be used. */
  problems?: string[];
}

// What the assistant is doing right now, shown live in the chat: thinking
// (the orchestrator is planning), acting (agents are working) and writing
// (the reply appearing).
type Activity = { phase: 'thinking' | 'acting' | 'writing' };
type InputMode = 'english' | 'sql' | 'python';

const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Code mode: a function of the dataset, or statements that change `rows`. */
export function wrapUserCode(code: string) {
  const c = code.trim();
  if (/^(\(?\s*\w*\s*\)?\s*=>|function\b|async\b)/.test(c)) return c;
  return `(dataset) => { let rows = dataset.rows.map(r => ({ ...r })); ${c}\n; return { ...dataset, rows }; }`;
}

/** What the chat offers to do: cards on its first page, chips under the conversation. */
export const CHAT_SUGGESTIONS: { label: string; desc: string; prompt: string; icon: IconName }[] = [
  { label: 'Clean the data', desc: 'Fix types, gaps and duplicates', prompt: 'Clean the data', icon: 'broom' },
  { label: 'Train a model', desc: 'Predict a column and explain it', prompt: 'Train a model', icon: 'cpu' },
  { label: 'Fill missing values', desc: 'With the median, column by column', prompt: 'Fill missing values with median', icon: 'layers' },
  { label: 'Full analysis', desc: 'Every step, ending in a report', prompt: 'Do a full analysis and write a report', icon: 'document' },
  { label: 'Run SQL', desc: 'A read-only query on your data', prompt: 'SELECT * FROM dataset LIMIT 10', icon: 'database' },
  { label: 'Reset data', desc: 'Back to the file as it came in', prompt: 'Reset the data', icon: 'restart' },
];

const MODES: { id: InputMode; label: string; desc: string; icon: IconName; placeholder: string }[] = [
  { id: 'english', label: 'Ask', desc: 'Plain English. The team plans the steps.', icon: 'chat', placeholder: 'Ask, or tell the team what to do…' },
  { id: 'sql', label: 'SQL', desc: 'A read-only query on your data.', icon: 'database', placeholder: 'SELECT … FROM dataset' },
  { id: 'python', label: 'Code', desc: 'JavaScript that changes rows, run in a sandbox.', icon: 'code', placeholder: 'rows = rows.filter(r => r.Age > 30)' },
];

/** Width of the visible page, excluding a vertical scrollbar. */
const viewportWidth = () =>
  (typeof document !== 'undefined' && document.documentElement.clientWidth) || window.innerWidth;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Phones get the chat as a sheet from the bottom. */
function usePhone() {
  const q = '(max-width: 639px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return phone;
}

const BUTTON = 64;
const PAD = 12;
/** The chat's size on a computer: normal, or made bigger. */
const panelSize = (big: boolean) => {
  const h = window.innerHeight;
  return big
    ? { w: Math.min(680, viewportWidth() - 2 * PAD), h: Math.max(320, h - 48) }
    : { w: Math.min(424, viewportWidth() - 2 * PAD), h: Math.max(320, Math.min(700, h - 2 * PAD)) };
};

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => p.kind === 'bold' ? <strong key={i} className="font-semibold text-label">{p.text}</strong>
        : p.kind === 'code' ? <code key={i} className="font-code text-[12.5px] bg-fill px-1.5 py-px rounded-md">{p.text}</code>
          : <React.Fragment key={i}>{p.text}</React.Fragment>)}
    </>
  );
}

/** A reply, drawn from its little markdown. */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-2">
      {blocks(text).map((b, i) => b.kind === 'p'
        ? <p key={i}><Inlines parts={b.parts} /></p>
        : React.createElement(b.kind, { key: i, className: `${b.kind === 'ul' ? 'list-disc' : 'list-decimal'} pl-5 space-y-1 marker:text-label-3` },
          b.items.map((it, k) => <li key={k}><Inlines parts={it} /></li>)))}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-icon w-7 h-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
      aria-label={done ? 'Copied' : 'Copy this reply'} title={done ? 'Copied' : 'Copy'}
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => null); }}>
      <Icon name={done ? 'check' : 'copy'} size={16} className={done ? 'text-green' : ''} />
    </button>
  );
}

export default function AssistiveTouchBot({ swarm, onUndoAll, onOpenDetails, dataset }: AssistiveTouchBotProps) {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const isChatOpenRef = useRef(false);
  useEffect(() => { isChatOpenRef.current = isChatOpen; }, [isChatOpen]);
  const welcome: ChatMessage = { id: 'welcome-msg', role: 'assistant', content: '', timestamp: now() };
  const [messages, setMessages] = useState<ChatMessage[]>([welcome]);
  const [inputText, setInputText] = useState('');
  const [inputMode, setInputMode] = useState<InputMode>('english');
  const [modeMenu, setModeMenu] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [big, setBig] = useState(false);
  const phone = usePhone();
  const run = swarm.run;
  const working = !!run && ['running', 'paused', 'cancelling'].includes(run.status);
  // The reply currently being written out on screen, and how much of it shows.
  const [reveal, setReveal] = useState<{ id: string; shown: number } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const opener = useRef<HTMLDivElement | null>(null);

  // Where the button (closed) or the chat (open, on a computer) sits.
  const mx = useMotionValue(100);
  const my = useMotionValue(100);
  const dragControls = useDragControls();

  // 1. Start at the right edge, low down.
  useEffect(() => {
    const w = viewportWidth();
    const h = window.innerHeight;
    if (w > 50 && h > 50) {
      mx.set(w - BUTTON);
      my.set(Math.max(0, Math.min(h - BUTTON, h - 185)));
    }
  }, []);

  // 2. Keep the closed button fully visible, snapped to the nearest edge (never moves an open chat).
  useEffect(() => {
    const clampToVisibleScreen = () => {
      if (isChatOpenRef.current) return;
      const w = viewportWidth();
      const h = window.innerHeight;
      if (w <= 50 || h <= 50) return;
      const cx = mx.get(), cy = my.get();
      const dLeft = cx, dRight = w - BUTTON - cx, dTop = cy, dBottom = h - BUTTON - cy;
      const minDist = Math.min(dLeft, dRight, dTop, dBottom);
      const side = minDist === dLeft || minDist === dRight;
      const targetX = minDist === dLeft ? 0 : minDist === dRight ? w - BUTTON : Math.max(0, Math.min(w - BUTTON, cx));
      const targetY = side ? Math.max(0, Math.min(h - BUTTON, cy)) : minDist === dTop ? 0 : h - BUTTON;
      if (targetX !== cx || targetY !== cy) { mx.set(targetX); my.set(targetY); }
    };
    window.addEventListener('resize', clampToVisibleScreen);
    // Checked again a few times while a slow page settles.
    const timers = [100, 300, 600, 1200, 2500, 4500].map(t => setTimeout(clampToVisibleScreen, t));
    return () => { window.removeEventListener('resize', clampToVisibleScreen); timers.forEach(clearTimeout); };
  }, []);

  const handleDragEnd = () => {
    // Snap to the left or right edge, like iOS AssistiveTouch, between the top bar and the bottom.
    const w = viewportWidth(), h = window.innerHeight, margin = 16;
    const targetX = mx.get() < w / 2 ? margin : w - BUTTON - margin;
    const targetY = Math.max(margin + 64, Math.min(h - BUTTON - margin - 50, my.get()));
    animate(mx, targetX, { type: 'spring', stiffness: 450, damping: 25 });
    animate(my, targetY, { type: 'spring', stiffness: 450, damping: 25 });
  };

  /** Keeps the open chat on screen at its current size. */
  const fitPanel = (isBig = big, spring = true) => {
    const { w, h } = panelSize(isBig);
    const x = Math.max(PAD, Math.min(viewportWidth() - w - PAD, mx.get()));
    const y = Math.max(PAD, Math.min(window.innerHeight - h - PAD, my.get()));
    if (spring) { animate(mx, x, { type: 'spring', stiffness: 380, damping: 30 }); animate(my, y, { type: 'spring', stiffness: 380, damping: 30 }); }
    else { mx.set(x); my.set(y); }
  };

  const openChat = () => {
    if (!phone) fitPanel(big);
    setIsChatOpen(true);
  };
  const closeChat = () => {
    setModeMenu(false);
    setIsChatOpen(false);
    // The button goes back to the nearest side.
    setTimeout(() => {
      const w = viewportWidth();
      animate(mx, mx.get() + 200 < w / 2 ? 16 : w - BUTTON - 16, { type: 'spring', stiffness: 400, damping: 30 });
      animate(my, Math.max(80, Math.min(window.innerHeight - BUTTON - 66, my.get() + 40)), { type: 'spring', stiffness: 400, damping: 30 });
    }, 50);
    // Back to the button once it is showing again.
    setTimeout(() => opener.current?.focus(), 420);
  };

  useEffect(() => {
    if (!isChatOpen) return;
    const onResize = () => { if (!phone) fitPanel(big, false); };
    window.addEventListener('resize', onResize);
    // On a computer the box is ready to type in; a phone keeps its keyboard down until asked.
    const t = !phone ? setTimeout(() => inputRef.current?.focus(), 120) : undefined;
    return () => { window.removeEventListener('resize', onResize); if (t) clearTimeout(t); };
  }, [isChatOpen, phone, big]);

  // Auto scroll to bottom of chat
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'end' });
  };

  useEffect(() => {
    if (isChatOpen) setTimeout(scrollToBottom, 60);
    // Also follow the live status as it changes, so the current step stays in view.
  }, [messages, isChatOpen, activity, reveal?.shown]);

  // The box grows with what is typed, up to about seven lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [inputText, isChatOpen]);

  // Keep each request's run card up to date with the agents' progress
  // (adjusting state while rendering, as React recommends, not in an effect).
  const [seenRun, setSeenRun] = useState(run);
  if (seenRun !== run) {
    setSeenRun(run);
    if (run && messages.some(m => m.runId === run.id)) setMessages(prev => prev.map(m => (m.runId === run.id ? { ...m, run } : m)));
  }
  // While agents work, the header shows what they are doing.
  const shownActivity: Activity | null = activity ?? (run && ['running', 'cancelling'].includes(run.status) ? { phase: 'acting' } : null);

  const say = (content: string, extra: Partial<ChatMessage> = {}) => {
    const msg: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', content, timestamp: now(), ...extra };
    if (!prefersReducedMotion()) {
      setActivity({ phase: 'writing' });
      setReveal({ id: msg.id, shown: 0 });
    }
    setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]));
  };

  // When work this chat started ends, say what was done, with the evidence (once per run).
  const ended = (r: SwarmRun | null) => !!r && ['completed', 'partial', 'failed', 'cancelled'].includes(r.status);
  // (The runtime updates the run in place, so this looks at the run as it is now, not at a change.)
  if (run?.report && ended(run) && run.tasks.some(t => t.attempts > 0 || t.startedAt)
    && messages.some(m => m.runId === run.id) && !messages.some(m => m.id === `wrap-${run.id}`)) {
    say(wrapUp(run), { id: `wrap-${run.id}` });
  }

  const handleSendMessage = async (customText?: string) => {
    const raw = (customText ?? inputText).trim();
    if (!raw || isGenerating) return;
    if (!customText) setInputText('');
    const mode = customText ? 'english' : inputMode;

    setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'user', content: mode === 'english' ? raw : `[${mode === 'sql' ? 'SQL' : 'Code'}]\n${raw}`, timestamp: now() }]);

    // Small talk (hello, thanks, who made you) is answered at once, without planning.
    const chat = mode === 'english' ? smallTalk(raw) : null;
    if (chat) { say(chat); return; }

    if (working) {
      say('I’m still busy with your last request. Give me a moment to finish, or pause or stop it if you want me to switch to this.');
      return;
    }

    setIsGenerating(true);
    setActivity({ phase: 'thinking' });
    try {
      const history = messages.filter(m => m.id !== 'welcome-msg').slice(-8).map(m => ({ role: m.role, content: m.content }));
      const outcome = mode === 'sql'
        ? await swarm.planFromTasks(raw, [{ id: 't1', capability: 'sql.query', params: { sql: raw }, role: 'data_scientist', dependsOn: [], why: 'Run your SQL query.' }], 'I’ll run your query (read-only).')
        : mode === 'python'
          ? await swarm.planFromTasks(raw, [{ id: 't1', capability: 'data.custom_code', params: { code: wrapUserCode(raw), explanation: 'your code' }, role: 'data_engineer', dependsOn: [], why: 'Run your code in a sandbox.' }], swarm.approvalMode === 'ask' ? 'I’ll run your code in a sandbox once you approve it.' : 'I’ll run your code in a sandbox.')
          : await swarm.plan(raw, history);

      if (outcome.tasks.length && !outcome.problems.length) {
        // The plan is attached to the reply; approve it there.
        const r = swarm.latestRun();
        const autoRun = r && r.tasks.every(t => t.approved);
        say(startLine(outcome.reply, !autoRun), { runId: r?.id, run: r ?? undefined });
        // Plans that change nothing without your say-so start at once.
        if (autoRun) swarm.approveAndRun();
      } else if (outcome.tasks.length) {
        say(outcome.reply ? `${outcome.reply} Hmm, but the plan won’t run as it is:` : 'I tried, but I couldn’t put together a plan that would work:', { problems: outcome.problems.map(p => p.message) });
      } else {
        say(outcome.reply || 'I’m not quite sure what you’d like me to do there. Could you tell me the result you’re after?');
      }
    } catch (err: any) {
      say(`Sorry, something went wrong on my side: ${err?.message || 'the connection failed'}. Mind trying again in a moment?`);
    } finally {
      setIsGenerating(false);
      setActivity(prev => (prev?.phase === 'thinking' ? null : prev));
    }
  };

  // Writes the newest reply out a few characters at a time (about a second in
  // total, whatever its length), then clears the activity status.
  useEffect(() => {
    if (!reveal) return;
    const msg = messages.find(m => m.id === reveal.id);
    if (!msg) return;
    const finished = reveal.shown >= msg.content.length;
    const step = Math.max(2, Math.ceil(msg.content.length / 45));
    const timer = setTimeout(() => {
      if (finished) {
        setReveal(null);
        setActivity(null);
      } else {
        setReveal(r => r && { ...r, shown: r.shown + step });
      }
    }, 22);
    return () => clearTimeout(timer);
  }, [reveal, messages]);

  const runningTask = run?.tasks.find(t => t.status === 'running' || t.status === 'verifying');
  const activityOrb: OrbState =
    shownActivity?.phase === 'thinking' ? 'weaving'
    : shownActivity?.phase === 'writing' ? 'composing'
    : 'working';
  const activityLabel =
    shownActivity?.phase === 'thinking' ? 'Planning the steps…'
    : shownActivity?.phase === 'writing' ? 'Writing…'
    : run?.status === 'paused' ? 'Paused'
    : runningTask ? `${CAPABILITIES[runningTask.capability]?.label(runningTask.params) ?? 'Working'}…` : 'Working…';

  /** A fresh conversation. Agents already working carry on; the Agents panel still shows them. */
  const newChat = () => {
    if (isGenerating) return;
    setMessages([{ ...welcome, timestamp: now() }]);
    setReveal(null);
    setActivity(null);
    setInputText('');
    inputRef.current?.focus();
  };

  const conversation = messages.filter(m => m.id !== 'welcome-msg');
  const mode = MODES.find(m => m.id === inputMode)!;
  const canStop = working && run?.status !== 'cancelling' && !inputText.trim();
  const toggleBig = () => { const b = !big; setBig(b); fitPanel(b); };

  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (modeMenu) setModeMenu(false); else closeChat();
  };

  const size = panelSize(big);

  return (
    <div className="fixed inset-0 pointer-events-none z-[9999] select-none overflow-hidden" id="assistive_draggable_universe" data-swarm-ui>
      <AnimatePresence mode="wait">
        {!isChatOpen ? (
          /* The floating button: drag it anywhere; it snaps to the nearest side. */
          <motion.div
            key="assistive-icon"
            style={{ x: mx, y: my, touchAction: 'none' }}
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="fixed top-0 left-0 pointer-events-auto cursor-grab active:cursor-grabbing z-50 flex flex-col items-center justify-center p-1"
            drag
            dragMomentum={false}
            dragElastic={0.1}
            onDragEnd={handleDragEnd}
            onTap={openChat}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <div
              ref={opener}
              className="material w-16 h-16 rounded-full shadow-xl flex items-center justify-center select-none ring-1 ring-separator"
              role="button"
              tabIndex={0}
              aria-label="Open Ask AI"
              title="Ask AI"
              data-agent="ask-ai-open"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChat(); } }}
            >
              {/* The assistant's face: calm while idle, busy while the agents work. */}
              <Orb ai state={working ? 'working' : 'breathing'} size={64} label="Ask AI" />
            </div>
          </motion.div>
        ) : (
          <React.Fragment key="assistive-chat">
            {phone && (
              <motion.div className="fixed inset-0 bg-[var(--scrim)] pointer-events-auto" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeChat} aria-hidden="true" />
            )}
            <motion.div
              role="dialog"
              aria-label="Ask AI"
              onKeyDown={onPanelKey}
              style={phone ? { touchAction: 'pan-y' } : { x: mx, y: my, width: size.w, height: size.h, touchAction: 'none' }}
              initial={phone ? { y: 40, opacity: 0 } : { scale: 0.94, opacity: 0 }}
              animate={phone ? { y: 0, opacity: 1 } : { scale: 1, opacity: 1 }}
              exit={phone ? { y: 40, opacity: 0 } : { scale: 0.94, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className={`fixed z-50 pointer-events-auto flex flex-col overflow-hidden select-text bg-raised/95 backdrop-blur-2xl backdrop-saturate-150 ring-1 ring-separator shadow-[0_40px_100px_-24px_rgba(0,0,0,.35)]
                ${phone ? 'inset-x-0 bottom-0 top-[max(28px,env(safe-area-inset-top))] rounded-t-3xl' : 'top-0 left-0 rounded-[24px]'}`}
              id="assistive_chat_panel"
              drag={!phone}
              dragListener={false}
              dragControls={dragControls}
              dragMomentum={false}
              dragElastic={0}
              onDragEnd={() => fitPanel()}
            >
              {/* Top bar: who, what they're doing right now, and the actions. Also the drag handle. */}
              <div data-chat-handle className={`shrink-0 select-none border-b border-separator ${phone ? '' : 'cursor-move'}`}
                // Only the top bar drags the chat, never its buttons.
                onPointerDown={e => { if (!phone && !(e.target as HTMLElement).closest('button')) dragControls.start(e); }}>
                {phone && <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-fill-strong" aria-hidden="true" />}
                <div className="flex items-center gap-2.5 pl-4 pr-2.5 py-3">
                  <Orb ai size={32} state={shownActivity ? activityOrb : 'breathing'} label={shownActivity ? activityLabel : 'Ask AI'} />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-sans text-[14.5px] font-semibold tracking-[-0.01em] text-label leading-tight">Ask AI</h2>
                    <p className={`text-xs leading-tight truncate mt-0.5 ${shownActivity ? 'ai-shimmer' : 'text-label-2'}`} aria-live="polite">
                      {shownActivity ? activityLabel : 'Your agent team for every step'}
                    </p>
                  </div>
                  <div className="flex items-center">
                    <button type="button" className="btn btn-icon w-8 h-8" onClick={onOpenDetails} aria-label="Agents panel: the task map, messages and incidents" title="Agents panel" data-agent="ask-ai-details">
                      <Icon name="agents" size={20} />
                    </button>
                    <button type="button" className="btn btn-icon w-8 h-8" onClick={newChat} disabled={isGenerating || !conversation.length} aria-label="New chat" title="New chat" data-agent="ask-ai-new-chat">
                      <Icon name="newChat" size={20} />
                    </button>
                    {!phone && (
                      <button type="button" className="btn btn-icon w-8 h-8" onClick={toggleBig} aria-label={big ? 'Make the chat smaller' : 'Make the chat bigger'} title={big ? 'Smaller' : 'Bigger'} aria-pressed={big}>
                        <Icon name={big ? 'minimize' : 'maximize'} size={20} />
                      </button>
                    )}
                    <button type="button" className="btn btn-icon w-8 h-8" onClick={closeChat} aria-label="Close Ask AI" title="Close (Esc)" data-agent="ask-ai-close">
                      <Icon name="close" size={22} />
                    </button>
                  </div>
                </div>
              </div>

              {/* The conversation, or the first page when there is none yet. */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain select-text" style={{ WebkitOverflowScrolling: 'touch' }}>
                {!conversation.length && !activity ? (
                  <div className="min-h-full flex flex-col items-center justify-center text-center px-5 py-6">
                    <Orb ai state="breathing" size={64} label="Ask AI" />
                    <h3 className="mt-4 font-display text-[24px] font-semibold leading-tight tracking-tight text-label">What should the team do?</h3>
                    <p className="mt-2 max-w-[320px] text-[13.5px] leading-relaxed text-label-2">
                      The agents work right here on the page while you watch. Every change can be undone.
                    </p>
                    <p className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full bg-fill px-3 py-1 text-xs text-label-2">
                      {dataset ? <>Working on <span className="font-medium text-label truncate">{dataset.name}</span>{dataset.rows ? <span className="shrink-0">· {dataset.rows.toLocaleString()} rows</span> : null}</> : 'No data open yet: import a file, or ask anyway'}
                    </p>
                    <div className="mt-5 grid w-full grid-cols-1 min-[380px]:grid-cols-2 gap-2" id="chat_suggestions">
                      {CHAT_SUGGESTIONS.slice(0, 4).map(s => (
                        <button key={s.label} type="button" onClick={() => void handleSendMessage(s.prompt)} data-agent={`ask-ai-suggest-${s.icon}`}
                          className="group flex items-start gap-2.5 text-left rounded-2xl bg-raised ring-1 ring-separator px-3 py-2.5 transition hover:ring-label-3 hover:shadow-[0_6px_20px_-10px_rgba(0,0,0,.25)] active:scale-[0.98]">
                          <Icon name={s.icon} size={20} className="mt-px text-label-2 transition-colors group-hover:text-label" />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-medium text-label leading-snug">{s.label}</span>
                            <span className="mt-0.5 block text-[11.5px] leading-snug text-label-2">{s.desc}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-4 space-y-5">
                    {conversation.map(m => {
                      if (m.role === 'user') {
                        const u = userMessage(m.content);
                        return (
                          <div key={m.id} className="flex justify-end">
                            <div className="max-w-[85%] rounded-[18px] rounded-br-md bg-fill px-3.5 py-2 text-[14px] leading-relaxed text-label" title={m.timestamp}>
                              {u.mode !== 'english' && <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-label-3">{u.mode === 'sql' ? 'SQL' : 'Code'}</span>}
                              <span className={`whitespace-pre-wrap break-words ${u.mode !== 'english' ? 'font-code text-[12.5px]' : ''}`}>{u.text}</span>
                            </div>
                          </div>
                        );
                      }
                      const text = reveal?.id === m.id ? m.content.slice(0, reveal.shown) : m.content;
                      return (
                        <div key={m.id} className="group flex gap-2.5">
                          <AiIcon className="w-[18px] h-[18px] mt-[3px] shrink-0 text-[#C15F3C] dark:text-[#E8825F]" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 h-5 -mt-px">
                              <span className="text-xs font-medium text-label-2">Ask AI</span>
                              <span className="text-[11px] text-label-3 tabular-nums">· {m.timestamp}</span>
                              <span className="ml-auto -mr-1.5">{reveal?.id !== m.id && <CopyButton text={m.content} />}</span>
                            </div>
                            <div className="text-[14px] leading-relaxed text-label break-words"><Rich text={text} /></div>
                            {m.problems && (
                              <ul className="mt-2 list-disc pl-5 space-y-0.5 text-[13px] text-orange">
                                {m.problems.map((p, i) => <li key={i}>{p}</li>)}
                              </ul>
                            )}
                            {m.run && (
                              <ChatRunCard
                                run={m.run}
                                live={run?.id === m.run.id}
                                onRun={swarm.approveAndRun}
                                onApproveTask={swarm.approveTask}
                                onPause={swarm.pause}
                                onResume={swarm.resume}
                                onCancel={swarm.cancel}
                                onDiscard={swarm.discard}
                                onUndo={onUndoAll}
                                onDetails={onOpenDetails}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {activity?.phase === 'thinking' && (
                      <div className="flex items-center gap-2.5 text-[13.5px]" aria-live="polite">
                        <Orb ai state="weaving" label="Planning" />
                        <span className="ai-shimmer">Planning the steps…</span>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              {/* Follow-ups, the box, and how it works. */}
              <div className="shrink-0 px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] select-none">
                {conversation.length > 0 && !isGenerating && (
                  <div className="chat-chips -mx-3 px-3 pb-2 flex gap-1.5 overflow-x-auto">
                    {CHAT_SUGGESTIONS.map(s => (
                      <button key={s.label} type="button" onClick={() => void handleSendMessage(s.prompt)}
                        className="shrink-0 inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-raised ring-1 ring-separator text-xs font-medium text-label hover:bg-fill transition-colors">
                        <Icon name={s.icon} size={15} className="text-label-2" />{s.label}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void handleSendMessage(); }}
                  className="relative rounded-[20px] bg-raised ring-1 ring-separator shadow-[0_8px_24px_-14px_rgba(0,0,0,.3)] focus-within:ring-[1.5px] focus-within:ring-label-3 transition-shadow px-3.5 pt-3 pb-2"
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      // Enter sends; Shift+Enter starts a new line (and typing an accent or a Japanese word never sends).
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void handleSendMessage(); }
                    }}
                    placeholder={mode.placeholder}
                    aria-label="Message to the agent team"
                    data-agent="ask-ai-input"
                    spellCheck={inputMode === 'english'}
                    className={`block w-full resize-none bg-transparent outline-none focus-visible:shadow-none text-label placeholder:text-label-3 leading-relaxed max-h-[168px] select-text ${inputMode === 'english' ? 'text-[14px]' : 'font-code text-[13px]'}`}
                  />
                  <div className="mt-2 flex items-center gap-1.5">
                    <div className="relative">
                      <button type="button" onClick={() => setModeMenu(o => !o)} aria-haspopup="menu" aria-expanded={modeMenu} data-agent="ask-ai-mode"
                        className="inline-flex items-center gap-1 h-7 pl-2 pr-1.5 rounded-lg bg-fill text-xs font-medium text-label hover:bg-fill-strong transition-colors" title="Ask, SQL or Code">
                        <Icon name={mode.icon} size={15} className="text-label-2" />{mode.label}<Icon name="chevronDown" size={14} className="text-label-3" />
                      </button>
                      <AnimatePresence>
                        {modeMenu && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setModeMenu(false)} aria-hidden="true" />
                            <motion.div role="menu" aria-label="How to send it" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.14 }}
                              className="absolute bottom-full left-0 z-20 mb-2 w-64 rounded-2xl bg-raised p-1.5 ring-1 ring-separator shadow-xl">
                              {MODES.map(m => (
                                <button key={m.id} type="button" role="menuitemradio" aria-checked={inputMode === m.id}
                                  onClick={() => { setInputMode(m.id); setModeMenu(false); inputRef.current?.focus(); }}
                                  className={`w-full flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${inputMode === m.id ? 'bg-fill' : 'hover:bg-fill'}`}>
                                  <Icon name={m.icon} size={20} className="mt-px text-label-2" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-[13px] font-medium text-label">{m.label}</span>
                                    <span className="block text-[11.5px] leading-snug text-label-2">{m.desc}</span>
                                  </span>
                                  {inputMode === m.id && <Icon name="check" size={18} className="mt-px text-label" />}
                                </button>
                              ))}
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>
                    <button type="button" data-agent="ask-ai-approval"
                      onClick={() => swarm.setApprovalMode(swarm.approvalMode === 'auto' ? 'ask' : 'auto')}
                      className="inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-fill text-xs font-medium text-label-2 hover:bg-fill-strong hover:text-label transition-colors min-w-0"
                      aria-label={`Approval: ${swarm.approvalMode === 'auto' ? 'Watch them work' : 'Ask me first'}. Switch to ${swarm.approvalMode === 'auto' ? 'Ask me first' : 'Watch them work'}`}
                      title={swarm.approvalMode === 'auto'
                        ? 'Watch them work: agents start at once and you watch. Every change is a saved version you can undo. Click for Ask me first.'
                        : 'Ask me first: agents plan first; changes to your data, models and dashboards wait for your approval. Click for Watch them work.'}>
                      <Icon name={swarm.approvalMode === 'auto' ? 'eye' : 'shield'} size={15} />
                      <span className="truncate">{swarm.approvalMode === 'auto' ? 'Watch them work' : 'Ask me first'}</span>
                    </button>
                    {canStop ? (
                      <button type="button" onClick={swarm.cancel} aria-label="Stop the agents" title="Stop the agents" data-agent="ask-ai-stop"
                        className="ml-auto grid place-items-center w-8 h-8 rounded-full bg-label text-canvas shrink-0 transition active:scale-95">
                        <span className="block w-[11px] h-[11px] rounded-[3px] bg-canvas" aria-hidden="true" />
                      </button>
                    ) : (
                      <button type="submit" disabled={!inputText.trim() || isGenerating} aria-label="Send" title="Send (Enter)" data-agent="ask-ai-send"
                        className="ml-auto grid place-items-center w-8 h-8 rounded-full bg-label text-canvas shrink-0 transition active:scale-95 disabled:opacity-30">
                        <Icon name="arrowUp" size={17} />
                      </button>
                    )}
                  </div>
                </form>
                <p className="mt-2 text-center text-[11px] text-label-3">Every number comes from the engines, never from AI.</p>
              </div>
            </motion.div>
          </React.Fragment>
        )}
      </AnimatePresence>
    </div>
  );
}
