import { describe, expect, it } from 'vitest';
import { newJupyterCell, type JupyterCell } from './jupyter';
import { changedElsewhere, definedNames, dependentCells, tablesNamed, usedNames } from './reactive';

const cell = (source: string, extra: Partial<JupyterCell> = {}): JupyterCell => ({ ...newJupyterCell('code', source), ...extra });
const ids = (cs: JupyterCell[]) => cs.map(c => c.source.split('\n')[0]);

describe('reactive cells', () => {
  it('reads which names Python code defines and uses', () => {
    expect([...definedNames('import pandas as pd, numpy\nfrom x import a, b as c\ndf = studio.table("s")\nx, y = 1, 2\ndf["z"] = 3\ntotal += 1\nfor i, r in df.iterrows():\n    pass\ndef f(a):\n    return a\nwith open("f") as fh:\n    pass', 'python')].sort())
      .toEqual(['a', 'c', 'df', 'f', 'fh', 'i', 'numpy', 'pd', 'r', 'total', 'x', 'y'].sort());
    expect([...usedNames('out = df.groupby("region").sum()  # by df2\nprint(f"{df3}")', 'python')].sort()).toEqual(['df', 'out']);
    expect(definedNames('if x == 1:\n    pass', 'python').size).toBe(0);
  });

  it('reads which names R code defines and uses', () => {
    expect([...definedNames('df <- studio::table("s")\ndf$x2 <- df$x * 2\ntotals = aggregate(x ~ g, df, sum)\nsummary(df) -> s\nfor (i in 1:3) print(i)', 'r')].sort())
      .toEqual(['df', 'i', 's', 'totals'].sort());
    expect(usedNames('m <- lm(y ~ x, data = my.df) # old_df', 'r').has('my.df')).toBe(true);
  });

  it('finds tables a cell names before it has run', () => {
    expect([...tablesNamed('a = studio.table("sales")\nb = studio.sql("SELECT * FROM orders o JOIN regions r ON o.r = r.id")')].sort()).toEqual(['orders', 'regions', 'sales']);
  });

  it('re-runs the cells that read the table and the cells that use their variables, in order', () => {
    const cells = [
      cell('import studio'),
      cell('df = studio.table("sales")', { reads: { sales: 2 } }),
      cell('other = studio.table("customers")', { reads: { customers: 1 } }),
      cell('by_region = df.groupby("region").sum()'),
      cell('chart = other.plot()'),
      cell('by_region.plot()'),
      cell('old = studio.table("sales", version=1)', { kept: { sales: 1 } }),
      cell('studio.save(by_region, "summary")'),
    ];
    expect(ids(dependentCells(cells, ['sales'], 'python'))).toEqual([
      'df = studio.table("sales")', 'by_region = df.groupby("region").sum()', 'by_region.plot()', 'studio.save(by_region, "summary")']);
    expect(ids(dependentCells(cells, ['customers'], 'python'))).toEqual(['other = studio.table("customers")', 'chart = other.plot()']);
  });

  it('never sets itself off: versions the notebook saved itself are not changes', () => {
    const cells = [
      cell('df = studio.table("sales")', { reads: { sales: 3 } }),
      cell('studio.save(df[df.x > 0], "sales")', { writes: [{ name: 'sales', version: 4 }] }),
    ];
    expect(changedElsewhere(cells, { sales: 4 })).toEqual([]);
    expect(changedElsewhere(cells, { sales: 5 })).toEqual([{ name: 'sales', from: 4, to: 5 }]);
    expect(changedElsewhere([cell('x', { reads: { orders: 1 } })], { orders: 2, other: 9 })).toEqual([{ name: 'orders', from: 1, to: 2 }]);
  });
});
