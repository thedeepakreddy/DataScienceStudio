/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// How the assistant writes in the chat (text only): a short, different "on it" each time work starts, a plain answer to
// small talk (who made it, hello, thanks), and a wrap-up after a run that says what was done with
// the evidence. Words only: every number in a wrap-up comes from the engines' own task results.
import { CAPABILITIES } from './catalog';
import type { SwarmRun } from './runtime';

const CREATOR = 'Deepak (Gorisi Deepak Reddy)';

// The last line used for each kind, so the same one never comes twice in a row.
const lastUsed = new Map<string, string>();

/** One line from the list, never the one used last time for this kind. */
export function pick(kind: string, lines: string[], random: () => number = Math.random): string {
  const pool = lines.length > 1 ? lines.filter(l => l !== lastUsed.get(kind)) : lines;
  const line = pool[Math.floor(random() * pool.length) % pool.length];
  lastUsed.set(kind, line);
  return line;
}

const STARTS = [
  'On it.', 'Sure, starting now.', 'Got it, I’m on it.', 'Okay, leave it with me.', 'Right, let’s do this.',
  'Happy to. Starting now.', 'Good call, I’m on it.', 'On it, give me a moment.', 'Sounds good, getting started.', 'Alright, on it.',
];
const ASKS = [
  'Here’s what I’d do. Have a look and approve when you’re happy.', 'Sure. This is my plan; approve it and I’ll start.',
  'Got it. Here’s the plan, waiting for your go-ahead.', 'Okay, I’ve lined this up. Approve it and I’ll get going.',
];

/** What the assistant says as work starts: a different opener each time, then the plan in a sentence. */
export function startLine(planReply: string, needsApproval: boolean, random?: () => number): string {
  const reply = planReply.trim();
  if (needsApproval) return reply ? `${pick('ask', ASKS, random)} ${reply}` : pick('ask', ASKS, random);
  // A reply that already opens like a person would doesn't get a second opener.
  if (/^(on it|sure|got it|okay|ok|alright|right|happy to|sounds good|will do)\b/i.test(reply)) return reply;
  return reply ? `${pick('start', STARTS, random)} ${reply}` : pick('start', STARTS, random);
}

// --- Small talk ------------------------------------------------------------------

const CREATOR_RE = /\b(who|which (company|person|team)|what (company|team))\b[^?]*\b(made|make|created|create|built|build|developed|develop|designed|design|wrote|programmed|owns|trained)\b[^?]*\byou\b|\byour (creator|maker|developer|author|founder|owner|builder)\b|\bwho('?s| is) behind (you|this)\b|\b(made|created|built|developed) by whom\b/i;
const MODEL_RE = /\b(which|what)\s+(ai\s+|llm\s+|language\s+)?(model|llm|ai|engine)\b[^?]*\b(are you|is this|is it|do you (use|run on)|powers? you|runs? you|are you (using|based on|built on))\b|\bare you\s+(claude|chatgpt|chat gpt|gpt[-\s\d.o]*|gemini|openai|llama|copilot|bard|grok|deepseek|mistral)\b|\bwhat\s+(are you|is this)\s+(powered|built|based|running)\s+(by|on)\b|\bwhich\s+(ai|llm|model)\s+(is this|are you)\b|\byour\s+(underlying\s+)?(model|llm)\b/i;
const WHO_RE = /^(hey |hi |hello )?(so )?(who|what) (are|r) (you|u)\b|^what('?s| is) your name\b|^introduce yourself\b/i;
const HELLO_RE = /^(hi|hey|hello|hiya|yo|good (morning|afternoon|evening)|namaste|hola)( there| team| buddy)?[!. ]*$/i;
const THANKS_RE = /^(thanks|thank you|thx|ty|cheers|great,? thanks|awesome,? thanks|perfect,? thanks|nice,? thanks)( so much| a lot)?[!. ]*$/i;
const HOW_RE = /^(how are you|how'?s it going|how are you doing|you good|how do you do)[?!. ]*$/i;

/** A reply to small talk, or null when the message is a real request. */
export function smallTalk(text: string, random?: () => number): string | null {
  const t = text.trim();
  if (!t || t.length > 120) return null;
  if (CREATOR_RE.test(t)) {
    return pick('creator', [
      `Deepak built me. ${CREATOR} made this studio and me with it, so I could do the data science work with you.`,
      `I was created by ${CREATOR}. Deepak built the whole studio, and I’m the part that does the work when you ask.`,
      `That’s ${CREATOR}. Deepak made me to plan and run data science work for you, start to finish.`,
    ], random);
  }
  if (MODEL_RE.test(t)) {
    return pick('model', [
      'I run on Claude, Anthropic’s AI model. Deepak built the studio and the agent team around it.',
      'Claude, made by Anthropic. Deepak put me together inside this studio so I can plan and run your data work.',
      'I’m powered by Claude from Anthropic, set up by Deepak to work on your data with you.',
    ], random);
  }
  if (WHO_RE.test(t)) {
    return pick('who', [
      `I’m the assistant in Data Science Studio, made by ${CREATOR}. I lead a team of specialist agents: tell me what you need and we’ll clean, explore, test, model and report on your data while you watch.`,
      `I’m the studio’s AI assistant. Deepak built me to do the hands-on work: cleaning data, running statistics, training models and writing reports. What would you like to do?`,
    ], random);
  }
  if (HELLO_RE.test(t)) {
    return pick('hello', [
      'Hey! What are we working on today?', 'Hi there. What would you like me to do with your data?',
      'Hello! Tell me what you need and I’ll get the team on it.', 'Hey, good to see you. What’s on your mind?',
    ], random);
  }
  if (THANKS_RE.test(t)) {
    return pick('thanks', [
      'You’re welcome! Anything else you want me to look at?', 'Anytime. Just say if you want to go further.',
      'Glad that helped. What’s next?', 'No problem at all. I’m here if you need more.',
    ], random);
  }
  if (HOW_RE.test(t)) {
    return pick('how', [
      'Doing well, thanks for asking! Ready when you are. What should we work on?',
      'All good here, and the engines are warm. What can I do for you?',
    ], random);
  }
  return null;
}

// --- Wrap-up after a run ---------------------------------------------------------

const DONE = [
  'All done. Here’s what I found.', 'Finished! Here’s the rundown.', 'That’s wrapped up. Here’s what came out of it.',
  'Done. Quick summary of what I did:', 'Okay, that’s finished. Here’s where it landed.', 'All set. Here’s what happened.',
];
const PARTIAL = [
  'Mostly done, but not everything went through. Here’s where it landed.', 'I got most of it done. A couple of things didn’t work, details below.',
  'Partly done. Here’s what worked and what didn’t.',
];
const FAILED = [
  'Sorry, I couldn’t get that done. Here’s what went wrong.', 'That didn’t work out, I’m afraid. Here’s what happened.',
  'I hit a wall on that one. Here’s what went wrong.',
];
const CANCELLED = ['Stopped, as you asked. Here’s what got done before that.', 'Okay, I’ve stopped. This is what was finished:'];

const SKIP = new Set(['nav.open_step', 'verify.review']);
const seconds = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

/** What could come next, from what this run did (a question, the way a colleague would ask). */
function nextStep(run: SwarmRun): string {
  const steps = new Set(run.tasks.filter(t => t.status === 'completed' && !SKIP.has(t.capability)).map(t => CAPABILITIES[t.capability]?.step));
  if (steps.has('ml') && !steps.has('dashboard') && !steps.has('reports')) return 'Want me to put this on a dashboard or write it up as a report?';
  if ((steps.has('clean') || steps.has('eda')) && !steps.has('ml')) return 'Want me to keep going, say test a relationship or train a model on this?';
  if (steps.has('stats') && !steps.has('ml')) return 'Should I build a model on top of this, or dig into another question?';
  return pick('next', ['Anything else you want me to dig into?', 'What would you like to do next?', 'Want me to take it further?']);
}

/**
 * The message after a run ends: an opener, what was done with each result (the engines' own
 * summaries, which hold the real numbers), how it was checked, what didn't work, and a next step.
 */
export function wrapUp(run: SwarmRun, random?: () => number): string {
  const report = run.report;
  if (!report) return '';
  const opener = pick(`end-${report.status}`, report.status === 'completed' ? DONE : report.status === 'partial' ? PARTIAL : report.status === 'cancelled' ? CANCELLED : FAILED, random);
  const done = run.tasks.filter(t => t.status === 'completed' && !SKIP.has(t.capability));
  const label = (c: string, p: unknown) => CAPABILITIES[c]?.label(p) ?? c;
  const lines: string[] = [opener, ''];

  if (done.length) {
    const shown = done.slice(0, 8);
    lines.push(...shown.map(t => {
      const summary = (t.result?.summary ?? '').trim();
      return summary ? `- **${label(t.capability, t.params)}**: ${summary}` : `- **${label(t.capability, t.params)}**`;
    }));
    if (done.length > shown.length) lines.push(`- …and ${done.length - shown.length} more (open Details to see them all).`);
  } else if (report.status !== 'failed') {
    lines.push('Nothing was finished.');
  }

  if (report.problems.length) {
    lines.push('', report.status === 'failed' ? '**What went wrong**' : '**Didn’t work**');
    lines.push(...report.problems.slice(0, 5).map(p => `- ${p.label}: ${p.reason}`));
  }

  // The evidence: how the results were checked, and what changed in the data.
  const proof: string[] = [];
  if (done.length) {
    const reviewed = report.reviews.length, against = report.reviews.filter(r => !r.agrees).length;
    proof.push(reviewed
      ? `Every result was checked by the agent that made it, and ${reviewed} had an independent review${against ? `; ${against} disagreed, so treat ${against === 1 ? 'that one' : 'those'} with care` : ' that agreed'}.`
      : `Every result was checked by the agent that made it.`);
  }
  if (report.orchestrator?.summary && report.orchestrator.verdict !== 'complete') proof.push(report.orchestrator.summary);
  if (report.data.endVersionId && report.data.endVersionId !== report.data.startVersionId && report.data.rows != null) {
    proof.push(`The data is now ${report.data.rows.toLocaleString()} rows × ${report.data.columns} columns, saved as a new version you can undo.`);
  }
  proof.push(`Took ${seconds(report.durationMs)}.`);
  lines.push('', proof.join(' '));

  if (report.status === 'completed' || report.status === 'partial') lines.push('', nextStep(run));
  else if (report.status === 'failed') lines.push('', 'Want me to try another way? Tell me a bit more and I’ll have another go.');
  return lines.join('\n').trim();
}
