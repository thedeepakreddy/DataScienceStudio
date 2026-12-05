import { describe, expect, it } from 'vitest';
import { blocks, inline, userMessage } from './chatText';

describe('chat text', () => {
  it('reads bold and code inside a line', () => {
    expect(inline('Fit on **Churn** with `median`.')).toEqual([
      { kind: 'text', text: 'Fit on ' }, { kind: 'bold', text: 'Churn' }, { kind: 'text', text: ' with ' },
      { kind: 'code', text: 'median' }, { kind: 'text', text: '.' },
    ]);
  });

  it('keeps half-written marks as plain text', () => {
    expect(inline('Working on **Chu')).toEqual([{ kind: 'text', text: 'Working on **Chu' }]);
    expect(inline('Use `med')).toEqual([{ kind: 'text', text: 'Use `med' }]);
  });

  it('groups list lines and keeps paragraphs apart', () => {
    const b = blocks('Here is the plan:\n- Clean the data\n- Train a model\n\n1. First\n2. Second\nDone.');
    expect(b.map(x => x.kind)).toEqual(['p', 'ul', 'ol', 'p']);
    expect(b[1]).toEqual({ kind: 'ul', items: [[{ kind: 'text', text: 'Clean the data' }], [{ kind: 'text', text: 'Train a model' }]] });
  });

  it('knows SQL and code messages', () => {
    expect(userMessage('[SQL]\nSELECT 1')).toEqual({ mode: 'sql', text: 'SELECT 1' });
    expect(userMessage('[Code]\nrows = rows.slice(1)')).toEqual({ mode: 'code', text: 'rows = rows.slice(1)' });
    expect(userMessage('Clean the data')).toEqual({ mode: 'english', text: 'Clean the data' });
  });
});
