import { CHART_COLORS } from '../utils/chartTheme';
import React, { useState } from 'react';
import { useDashboardContext } from './DashboardContext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { SlidersHorizontal } from 'lucide-react';
import { AGG_LABEL, byGroup, type Agg } from './dashboard/aggregate';

interface SmartBarChartProps {
  categoryColumn: string;
  valueColumn: string;
  /** How each bar summarises its rows (average by default). */
  aggregation?: Agg;
}

const COLORS = CHART_COLORS;

/** Most categories a bar chart shows; the rest are counted in a note. */
const BAR_LIMIT = 15;

export default function SmartBarChart({ categoryColumn, valueColumn, aggregation: initialAgg = 'avg' }: SmartBarChartProps) {
  const { filteredData, categoryFilters, toggleCategoryFilter } = useDashboardContext();
  const selected = categoryFilters[categoryColumn] ?? [];
  const [layout, setLayout] = useState<'horizontal' | 'vertical'>('horizontal');
  // Average is the safer default: summing age, tenure, price or a rating is rarely meaningful.
  const [aggregation, setAggregation] = useState<Agg>(initialAgg);
  React.useEffect(() => setAggregation(initialAgg), [initialAgg]);

  if (!filteredData || filteredData.length === 0) {
    return (
      <div className="card p-4 sm:p-4 min-h-[300px] flex flex-col items-center justify-center">
        <h3 className="text-sm font-semibold tracking-tight text-label mb-4">{valueColumn} by {categoryColumn}</h3>
        <p className="text-label-3 text-xs text-center">No data available.</p>
      </div>
    );
  }

  // Summarise each category (missing values never pull an average toward zero). Categories with no
  // valid values have no bar (not a 0), and when there are more than 15 the chart says so.
  const groups = byGroup(filteredData, categoryColumn, aggregation === 'count' ? undefined : valueColumn, aggregation);
  const ranked = groups
    .filter((g): g is typeof g & { value: number } => g.value !== null)
    .map(g => ({ name: g.name, value: Math.round(g.value * 100) / 100 }))
    .sort((a, b) => b.value - a.value);
  const chartData = ranked.slice(0, BAR_LIMIT);
  const noValues = groups.length - ranked.length;
  const hidden = ranked.length - chartData.length;

  const toggleLayout = () => {
    setLayout(prev => prev === 'horizontal' ? 'vertical' : 'horizontal');
  };

  return (
    <div className="card p-4 sm:p-4 min-h-[300px] flex flex-col relative">
      <div className="flex justify-between items-start mb-4">
        <h3 className="text-sm font-semibold tracking-tight text-label overflow-hidden text-ellipsis whitespace-nowrap pr-2">
          {aggregation === 'count' ? `Rows by ${categoryColumn}` : `${AGG_LABEL[aggregation]} ${valueColumn} by ${categoryColumn}`}
        </h3>
        <div className="flex items-center gap-1.5 shrink-0">
          <select value={aggregation} onChange={e => setAggregation(e.target.value as Agg)} aria-label="How to summarise"
            className="px-1.5 py-1 bg-fill hover:bg-fill-strong rounded text-[11px] font-medium text-label-2 outline-none cursor-pointer">
            {(Object.keys(AGG_LABEL) as Agg[]).map(a => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}
          </select>
          <button onClick={toggleLayout} className="p-1.5 bg-fill hover:bg-fill-strong rounded text-label-2 transition-colors" title="Toggle Layout">
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {(hidden > 0 || noValues > 0) && (
        <p className="-mt-2 mb-2 text-[11px] text-label-3">
          {hidden > 0 && `Top ${chartData.length} of ${ranked.length.toLocaleString()} categories shown.`}
          {hidden > 0 && noValues > 0 && ' '}
          {noValues > 0 && `${noValues.toLocaleString()} ${noValues === 1 ? 'category has' : 'categories have'} no ${valueColumn} values.`}
        </p>
      )}
      <div className="w-full h-[280px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout={layout} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={layout === 'horizontal'} vertical={layout === 'vertical'} />
            
            {layout === 'horizontal' ? (
              <>
                <XAxis dataKey="name" type="category" stroke="var(--chart-axis)" fontSize={10} angle={-45} textAnchor="end" height={60} />
                <YAxis type="number" stroke="var(--chart-axis)" fontSize={10} width={40} />
              </>
            ) : (
              <>
                <XAxis type="number" stroke="var(--chart-axis)" fontSize={10} />
                <YAxis dataKey="name" type="category" stroke="var(--chart-axis)" fontSize={10} width={80} />
              </>
            )}

            <Tooltip
              cursor={{ fill: 'var(--fill)' }}
            />
            <Bar
              dataKey="value"
              radius={[4, 4, 4, 4]}
              label={{ position: layout === 'horizontal' ? 'top' : 'right', fill: 'var(--chart-axis)', fontSize: 10 }}
              cursor="pointer"
              onClick={(entry: any) => {
                const name = String(entry?.payload?.name ?? entry?.name ?? '');
                if (name) toggleCategoryFilter(categoryColumn, name);
              }}
            >
              {chartData.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={COLORS[index % COLORS.length]}
                  fillOpacity={selected.length && !selected.includes(entry.name) ? 0.35 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
