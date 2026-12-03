/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What a dashboard card shows, in words: used by the dashboard's lists, the Report and the agents.
import { AGG_LABEL, type Agg } from './aggregate';

export const baseType = (id: string) => id.split('#')[0];

export interface CardRecord { id?: string; type: string; title?: string; columnsToUse?: string[]; aggregation?: Agg }

/** "Count of rows by ContractType", "Average MonthlyCharges over Date", "Share by Gender"… */
export function describeCard(type: string, cols: string[] = [], agg?: Agg, title?: string): string {
  const t = baseType(type);
  if (title && title !== t) return title;
  const a = agg ?? 'avg';
  switch (t) {
    case 'KPI Cards': return 'Key numbers';
    case 'Bar Chart': return a === 'count' || !cols[1] ? `Count of rows by ${cols[0] ?? '…'}` : `${AGG_LABEL[a]} ${cols[1]} by ${cols[0]}`;
    case 'Line Chart': case 'Area Chart': return `${AGG_LABEL[a]} ${cols.slice(1).join(' & ') || '…'} over ${cols[0] ?? '…'}`;
    case 'Pie Chart': return `Share by ${cols[0] ?? '…'}`;
    case 'Scatter Plot': return `${cols[1] ?? '…'} against ${cols[0] ?? '…'}${cols[2] ? `, coloured by ${cols[2]}` : ''}`;
    case 'Histogram': return `Distribution of ${cols[0] ?? '…'}`;
    case 'Box Plot': return `Spread of ${cols[0] ?? '…'}${cols[1] ? ` by ${cols[1]}` : ''}`;
    case 'Heatmap Correlation Matrix': return cols.length ? `How ${cols.slice(0, 4).join(', ')}${cols.length > 4 ? '…' : ''} relate` : 'How the numbers relate';
    case 'Data Table': return cols.length ? `Table of ${cols.slice(0, 4).join(', ')}${cols.length > 4 ? '…' : ''}` : 'Data table';
    default: return t;
  }
}

/** The filters in effect, in words: "ContractType is Month-to-month or Two Year", "MonthlyCharges from 50 to 115.7". */
export function describeFilters(categories: Record<string, string[]> = {}, ranges: Record<string, { min: number; max: number; currentMin?: number; currentMax?: number }> = {}): string[] {
  const fmt = (v: number) => Number(v.toPrecision(5)).toLocaleString();
  return [
    ...Object.entries(categories).filter(([, v]) => v?.length).map(([c, v]) => `${c} is ${v.length === 1 ? v[0] : `${v.slice(0, -1).join(', ')} or ${v[v.length - 1]}`}`),
    ...Object.entries(ranges).filter(([, s]) => (s.currentMin ?? s.min) > s.min || (s.currentMax ?? s.max) < s.max).map(([c, s]) => `${c} from ${fmt(s.currentMin ?? s.min)} to ${fmt(s.currentMax ?? s.max)}`),
  ];
}
