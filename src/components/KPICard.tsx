import React from 'react';
import { useDashboardContext } from './DashboardContext';
import { LineChart, Line, ResponsiveContainer, YAxis } from 'recharts';
import { columnSummary } from '../utils/numeric';

interface KPICardProps {
  column: string;
}

export default function KPICard({ column }: KPICardProps) {
  const { filteredData } = useDashboardContext();

  if (!filteredData || filteredData.length === 0) return null;

  // Only valid numbers count: an empty cell is not a 0 (Number(null) and Number('') are 0 in JavaScript).
  const { values, n, missing, invalid, mean, min, max } = columnSummary(filteredData, column);
  if (n === 0) {
    return (
      <div className="card p-4 flex flex-col justify-center min-h-32">
        <span className="text-xs text-label-2 truncate" title={column}>{column}</span>
        <span className="mt-1 text-sm text-label-3">No numeric values</span>
      </div>
    );
  }

  const avg = mean as number;
  const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

  // Sparkline of the most recent rows, for a sense of spread.
  const sparkData = values.slice(-20).map((v, i) => ({ value: v, index: i }));

  return (
    <div className="card p-4 flex flex-col min-h-32">
      <span className="shrink-0 text-xs text-label-2 truncate" title={column}>{column}</span>

      <div className="mt-1 shrink-0 flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-[30px] leading-none font-numeral tabular-nums text-label">{format(avg)}</span>
        <span className="text-xs text-label-3">average</span>
      </div>

      <div className="mt-3 h-9 min-h-0 -mx-1" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={sparkData}>
            <YAxis domain={['dataMin', 'dataMax']} hide />
            <Line type="monotone" dataKey="value" stroke="var(--chart-1)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <p className="mt-2 shrink-0 text-xs text-label-2 tabular-nums">
        Range {format(min as number)} – {format(max as number)}
      </p>
      <p className="shrink-0 text-[11px] text-label-3 tabular-nums" title={missing + invalid ? `${missing.toLocaleString()} empty and ${invalid.toLocaleString()} not numbers, left out` : undefined}>
        N = {n.toLocaleString()}{missing + invalid ? ` of ${filteredData.length.toLocaleString()} rows` : ''}
      </p>
    </div>
  );
}
