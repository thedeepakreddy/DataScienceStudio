/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// "Copy fix prompt for Claude": everything needed to fix an error, written as a task. It names
// no person (no names, emails or accounts): only what failed, where, how often and the stack.
import type { Issue } from './types';

const WHERE: Record<string, string> = {
  engine: 'the Python engine (mlops_service/, FastAPI; capabilities in mlops_service/engine/capabilities/)',
  kernels: 'the notebook kernel service (kernel_service/, Python and R kernels)',
  studio: 'the studio server (server.ts and the modules next to it, Node/Express)',
  browser: 'the studio web app (src/, React 19 + TypeScript + Vite)',
};

export function fixPrompt(i: Issue): string {
  const s = i.sample ?? ({} as Issue['sample']);
  const lines = [
    `Fix this ${i.level === 'warn' ? 'warning' : 'error'} in Data Science Studio (repository thedeepakreddy/DataScienceStudio).`,
    '',
    `Where it happens: ${WHERE[i.service] ?? i.service}.`,
    `Message: ${i.message}`,
    `How often: ${i.count} time${i.count === 1 ? '' : 's'}, ${i.users} ${i.users === 1 ? 'person' : 'people'}, first ${new Date(i.first).toISOString()}, last ${new Date(i.last).toISOString()}.`,
  ];
  if (i.version) lines.push(`Version: ${i.version}.`);
  if (s.request || s.path) lines.push(`Request: ${s.request ?? s.path}${s.status ? ` → ${s.status}` : ''}.`);
  if (s.where) lines.push(`Page or step: ${s.where}.`);
  if (s.browser || s.os) lines.push(`Browser: ${[s.browser, s.os].filter(Boolean).join(' on ')}.`);
  if (s.stack) lines.push('', 'Stack trace:', '```', s.stack.trim(), '```');
  lines.push('',
    'Please:',
    '1. Read CLAUDE.md first and follow it.',
    '2. Find the root cause from the stack and the code (don\'t only hide the message).',
    '3. Fix it, and add a test that fails before the fix and passes after.',
    '4. If the cause is bad input from the user, show a clear message in simple English instead of failing.',
    '5. Run the checks for the parts you changed (npx tsc --noEmit, npm test, and for the engine: ENGINE_SCHEDULER=0 pytest tests -k "not text_model" and ruff check .).',
    '6. Tell me in simple words what was wrong and what you changed.');
  return lines.join('\n');
}
