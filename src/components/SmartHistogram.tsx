import React from 'react';
import { HISTOGRAM_RULE, histogramBins, numericValues } from '../utils/numeric';
import { useDashboardContext } from './DashboardContext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

interface SmartHistogramProps {
  column: string;
}

export default function SmartHistogram({ column }: SmartHistogramProps) {
  const { filteredData } = useDashboardContext();

  if (!filteredData || filteredData.length === 0) return null;

  const values = numericValues(filteredData, column).values; // empty cells are not 0s
  if (values.length === 0) {
    return (
      <div className="card p-4 sm:p-4 min-h-[300px] flex flex-col items-center justify-center">
        <h3 className="text-sm font-semibold tracking-tight text-label mb-4">Distribution of {column}</h3>
        <p className="text-label-3 text-xs text-center">No numeric data available for this column.</p>
      </div>
    );
  }

  // One documented rule for every histogram; every value lands in a bin, a single value is one bar.
  const fmtEdge = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : String(parseFloat(v.toPrecision(3))));
  const bins = histogramBins(values, 20).map(b => ({ ...b, label: b.from === b.to ? fmtEdge(b.from) : `${fmtEdge(b.from)} – ${fmtEdge(b.to)}` }));

  return (
    <div className="card p-4 sm:p-4 min-h-[300px] flex flex-col">
       <h3 className="text-sm font-semibold tracking-tight text-label mb-4">
        Distribution of {column}
      </h3>
      <div className="w-full h-[280px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bins} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={9} minTickGap={20} />
            <YAxis stroke="var(--chart-axis)" fontSize={10} width={40} />
            <Tooltip
              cursor={{ fill: 'var(--fill)' }}
            />
            <Bar dataKey="count" fill="var(--chart-4)" radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-[11px] text-label-3">{values.length.toLocaleString()} values · {HISTOGRAM_RULE}</p>
    </div>
  );
}
