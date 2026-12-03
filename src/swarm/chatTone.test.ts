import { describe, expect, it } from 'vitest';
import { parseCSV } from '../utils/csvParser';
import { rulePlan } from './plan';
import { fakePort, make, runToEnd, csv } from './testkit';
import { pick, smallTalk, startLine, wrapUp } from './chatTone';

describe('chat tone', () => {
  it('never uses the same opener twice in a row', () => {
    const lines = ['a', 'b', 'c'];
    let prev = '';
    for (let i = 0; i < 30; i++) {
      const l = pick('t', lines);
      expect(l).not.toBe(prev);
      prev = l;
    }
  });

  it('opens work like a person, and asks for approval when it must wait', () => {
    const started = startLine('I’ll clean the data.', false, () => 0);
    expect(started).toMatch(/I’ll clean the data\.$/);
    expect(started.length).toBeGreaterThan('I’ll clean the data.'.length);
    expect(startLine('On it, cleaning now.', false)).toBe('On it, cleaning now.');
    expect(startLine('I’ll train a model.', true)).toMatch(/approve|go-ahead/i);
  });

  it('says Deepak made it, and answers small talk without planning', () => {
    for (const q of ['who created you?', 'Who made you', 'who built you', 'who is your creator', 'who developed you?']) {
      expect(smallTalk(q)).toMatch(/Deepak/);
    }
    expect(smallTalk('who are you?')).toMatch(/Deepak/);
    for (const q of ['which ai model are you?', 'What model are you', 'what AI do you use?', 'are you ChatGPT?', 'which llm is this', 'what are you powered by?', 'Are you Gemini']) {
      expect(smallTalk(q)).toMatch(/Claude/);
    }
    expect(smallTalk('hi')).toBeTruthy();
    expect(smallTalk('thanks!')).toBeTruthy();
    // Real requests go to the planner.
    expect(smallTalk('clean the data and train a model')).toBeNull();
    expect(smallTalk('who churned the most?')).toBeNull();
  });

  it('wraps up a run with what was done, the engines’ own results and how they were checked', async () => {
    const port = fakePort(parseCSV(csv, 'c.csv'));
    const plan = rulePlan('clean the data and train a model to predict Churn', port.getDataset());
    const { rt } = make(plan.tasks, port);
    rt.start();
    for (let i = 0; i < 50 && !rt.run.tasks.some(t => t.status === 'awaiting_approval'); i++) await new Promise(r => setTimeout(r, 5));
    rt.approveBatch();
    const run = await runToEnd(rt);
    expect(run.status).toBe('completed');
    const text = wrapUp(run);
    expect(text).toBeTruthy();
    for (const t of run.tasks.filter(t => t.status === 'completed' && t.capability !== 'verify.review' && t.result?.summary)) expect(text).toContain(t.result!.summary);
    expect(text).toMatch(/checked/);
    expect(text).toMatch(/independent review/);
    expect(text).toMatch(/Took \d+/);
    expect(text).toMatch(/dashboard|report/); // a next step that fits what was done
  });
});
