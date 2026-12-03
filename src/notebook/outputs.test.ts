import { describe, expect, it } from 'vitest';
import { chartCode, closest, diffVariables, errorLine, explainError, fold, outline, shownVariable, singleValue } from './outputs';

describe('a run in plain words', () => {
  it('finds the line an IPython error points at', () => {
    expect(errorLine(['---------', 'Cell In[3], line 4', '      2 x = 1', '----> 4 1/0'])).toBe(4);
    expect(errorLine(['  Cell In[2], line 1', '    x = (', '        ^', 'SyntaxError: incomplete input'])).toBe(1);
    expect(errorLine([])).toBeNull();
  });
  it('explains errors and finds the name that was meant', () => {
    const k = explainError({ ename: 'KeyError', evalue: "'amout'", traceback: ['Cell In[5], line 2'] }, ['amount', 'region']);
    expect(k).toMatchObject({ title: 'Column or key not found', didYouMean: 'amount', line: 2, missing: 'amout' });
    const n = explainError({ ename: 'NameError', evalue: "name 'sale' is not defined", traceback: [] }, ['sales', 'model']);
    expect(n.didYouMean).toBe('sales');
    const a = explainError({ ename: 'AttributeError', evalue: "'DataFrame' object has no attribute 'regon'", traceback: [] }, ['region']);
    expect(a.didYouMean).toBe('region');
    const r = explainError({ ename: 'Error', evalue: "object 'dff' not found", traceback: [] }, ['df']);
    expect(r).toMatchObject({ title: 'Name not found', didYouMean: 'df' });
    expect(explainError({ ename: 'ModuleNotFoundError', evalue: "No module named 'foo'", traceback: [] }, ['fo']).didYouMean).toBeNull();
    expect(closest('xyz', ['amount'])).toBeNull();
  });
  it('says what a run made and changed', () => {
    const before = [{ name: 'df', kind: 'table' as const, type: 'DataFrame', shape: [4000, 12] }, { name: 'old', kind: 'number' as const, type: 'int', preview: '1' }];
    const after = [{ name: 'df', kind: 'table' as const, type: 'DataFrame', shape: [3812, 12] }, { name: 'model', kind: 'model' as const, type: 'LogisticRegression', preview: 'LogisticRegression()' }];
    expect(diffVariables(before, after)).toEqual([
      { name: 'df', kind: 'table', what: 'changed', detail: '4,000 × 12 → 3,812 × 12' },
      { name: 'model', kind: 'model', what: 'new', detail: 'LogisticRegression()' },
      { name: 'old', kind: 'number', what: 'removed' },
    ]);
    expect(diffVariables(null, after)).toEqual([]);
  });
  it('folds long text, shows single values large and knows the shown variable', () => {
    const long = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
    expect(fold(long).hidden).toBe(76);
    expect(fold('a\nb').hidden).toBe(0);
    expect(singleValue({ output_type: 'execute_result', data: { 'text/plain': '0.8731' } })).toBe('0.8731');
    expect(singleValue({ output_type: 'execute_result', data: { 'text/plain': 'np.float64(2.5)' } })).toBe('2.5');
    expect(singleValue({ output_type: 'execute_result', data: { 'text/plain': '[1] 42' } })).toBe('42');
    expect(singleValue({ output_type: 'execute_result', data: { 'text/plain': 'a\nb' } })).toBeNull();
    expect(shownVariable('df = x\n# look\nsales  ')).toBe('sales');
    expect(shownVariable('sales.head()')).toBeNull();
  });
  it('outlines headings and code cells', () => {
    expect(outline([{ id: 'a', kind: 'text', source: '# Churn\nSome words\n## Data' }, { id: 'b', kind: 'code', source: 'import studio\n# Load the table\ndf = 1' }, { id: 'c', kind: 'code', source: 'import x\ndf.head()' }]))
      .toEqual([{ cellId: 'a', level: 1, text: 'Churn', kind: 'heading' }, { cellId: 'a', level: 2, text: 'Data', kind: 'heading' },
        { cellId: 'b', level: 4, text: 'Load the table', kind: 'code' }, { cellId: 'c', level: 4, text: 'df.head()', kind: 'code' }]);
  });
  it('writes chart code for the columns picked', () => {
    expect(chartCode('df', { name: 'amount', kind: 'number' })).toContain('df["amount"].plot.hist');
    expect(chartCode('df', { name: 'region', kind: 'text' }, { name: 'amount', kind: 'number' })).toContain('df.groupby("region")["amount"].mean()');
    expect(chartCode('df', { name: 'a', kind: 'number' }, { name: 'b', kind: 'number' })).toContain('plot.scatter(x="a", y="b"');
  });
});

describe('step titles and value labels', () => {
  it('takes the first comment as the title, skipping imports', async () => {
    const { stepTitle, lastExpression } = await import('./outputs');
    expect(stepTitle('import pandas as pd\n# Load the orders\ndf = 1')).toBe('Load the orders');
    expect(stepTitle('df = 1\n# later')).toBeNull();
    expect(stepTitle('#!/usr/bin/env python\nx=1')).toBeNull();
    expect(lastExpression('churn = studio.table("churn")\nchurn.tenure.mean()')).toBe('churn.tenure.mean()');
    expect(lastExpression('x = 3')).toBeNull();
    expect(lastExpression('x <- 3')).toBeNull();
    expect(lastExpression('a == b')).toBe('a == b');
    expect(lastExpression('print(1)')).toBeNull();
  });
});

describe('withError', () => {
  it('always gives a failed run an error card', async () => {
    const { withError } = await import('./outputs');
    expect(withError([], 'timeout', { ename: 'Timeout', evalue: 'ran longer than 3 s', traceback: [] })).toEqual([{ output_type: 'error', ename: 'Timeout', evalue: 'ran longer than 3 s', traceback: [] }]);
    expect(withError(undefined, 'error', null)[0]).toMatchObject({ output_type: 'error', ename: 'Error' });
    const shown = [{ output_type: 'error', ename: 'ValueError', evalue: '', traceback: [] }];
    expect(withError(shown, 'error', null)).toBe(shown);
    expect(withError([{ output_type: 'stream' }], 'ok', null)).toHaveLength(1);
  });
});

describe('a run, the same on every path', () => {
  it('keeps the error on the cell when the kernel reports it outside the outputs, and counts a timeout as a failure', async () => {
    const { ranCell } = await import('./outputs');
    const base = { reads: {}, writes: [], executionCount: 2, ms: 10, language: 'python' as const };
    const failed = ranCell({ ...base, status: 'error', outputs: [], error: { ename: 'KeyError', evalue: "'x'", traceback: [] } }, 'd["x"]');
    expect(failed.status).toBe('error');
    expect(failed.outputs).toEqual([{ output_type: 'error', ename: 'KeyError', evalue: "'x'", traceback: [] }]);
    const slow = ranCell({ ...base, status: 'timeout', outputs: [], error: null }, 'slow()');
    expect(slow.status).toBe('error');
    expect(slow.outputs[0]).toMatchObject({ output_type: 'error', ename: 'Timeout' });
    expect(ranCell({ ...base, status: 'ok', outputs: [], error: null }, 'x').outputs).toEqual([]);
  });
  it('notices when the code was edited after it ran', async () => {
    const { ranCell, editedSinceRun } = await import('./outputs');
    const r = ranCell({ reads: {}, writes: [], executionCount: 1, ms: 1, language: 'python', status: 'ok', outputs: [], error: null }, 'x = 1\n');
    expect(editedSinceRun({ source: 'x = 1', ...r })).toBe(false);   // trailing space doesn't count
    expect(editedSinceRun({ source: 'x = 2', ...r })).toBe(true);
    expect(editedSinceRun({ source: 'x = 2' })).toBe(false);          // never ran
  });
  it('says which packages are ready when an import fails', () => {
    expect(explainError({ ename: 'ModuleNotFoundError', evalue: "No module named 'xgboost'", traceback: [] }).meaning).toMatch(/lightgbm/);
    expect(explainError({ ename: 'Error', evalue: 'there is no package called ‘caret’', traceback: [] }).meaning).toMatch(/ggplot2/);
  });
});
