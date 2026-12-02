import { describe, expect, it } from 'vitest';
import { describeCard, describeFilters } from './cards';

describe('dashboard cards in words', () => {
  it('describes what each card shows', () => {
    expect(describeCard('Bar Chart#2', ['ContractType'], 'count')).toBe('Count of rows by ContractType');
    expect(describeCard('Bar Chart', ['Gender', 'Age'], 'median')).toBe('Median Age by Gender');
    expect(describeCard('Line Chart', ['Date', 'Revenue'])).toBe('Average Revenue over Date');
    expect(describeCard('Scatter Plot', ['a', 'b', 'g'])).toBe('b against a, coloured by g');
    expect(describeCard('Pie Chart', ['Gender'], undefined, 'My donut')).toBe('My donut');
  });
  it('describes the filters in effect, leaving out untouched ranges', () => {
    expect(describeFilters({ A: ['x', 'y'], B: [] }, { N: { min: 0, max: 10, currentMin: 2, currentMax: 10 }, M: { min: 0, max: 5 } }))
      .toEqual(['A is x or y', 'N from 2 to 10']);
  });
});
