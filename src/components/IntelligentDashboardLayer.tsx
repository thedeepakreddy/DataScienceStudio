import React, { useEffect, useState, useMemo } from 'react';
import AiIcon from './AiIcon';
import { useDashboardContext } from './DashboardContext';
import { usePipelineContext } from '../contexts/PipelineContext';
import { RefreshCw, Copy, Check, Plus, SlidersHorizontal, Maximize2 } from 'lucide-react';
import KPICard from './KPICard';
import SmartLineChart from './SmartLineChart';
import SmartBarChart from './SmartBarChart';
import SmartPieChart from './SmartPieChart';
import SmartScatterPlot from './SmartScatterPlot';
import SmartHistogram from './SmartHistogram';
import CorrelationHeatmap from './CorrelationHeatmap';
import SmartBoxPlot from './SmartBoxPlot';
import SmartAreaChart from './SmartAreaChart';
import SmartDataTable from './SmartDataTable';
import FiltersPanel from './FiltersPanel';
import SlicersPanel from './SlicersPanel';
import { isIdentifierColumn } from '../utils/csvParser';
import { apiFetch } from '../utils/api';
import Orb from './Orb';
import DashboardToolbar from './DashboardToolbar';
import DashGrid, { type GridItem } from './dashboard/DashGrid';
import ChartBuilder, { type ChartSpec } from './dashboard/ChartBuilder';
import FilterBar from './dashboard/FilterBar';
import Sheet from './dashboard/Sheet';
import { PALETTES, paletteColors, paletteStyle, type PaletteChoice } from './dashboard/palettes';
import { describeCard } from './dashboard/cards';
import { Group, Row, RowSelect, Seg } from './model/theatre/Scenes';
import { designDashboard } from '../swarm/dashboardDesign';
import AiPanel from './AiPanel';
import { PinTargetContext } from './pins/PinButton';
import PinnedResults, { PinsHint, pinGridItems, usePins } from './pins/PinnedResults';

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

// A dashboard may hold several charts of one type ("Bar Chart", "Bar Chart#2"…).
const baseType = (id: string) => id.split('#')[0];
const slug = (id: string) => id.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Ids for designed components: the first of a type keeps the type name, later ones get #2, #3… */
function withIds(components: any[]): any[] {
  const seen = new Map<string, number>();
  return components.map(c => {
    const n = (seen.get(c.type) ?? 0) + 1;
    seen.set(c.type, n);
    return { ...c, id: n === 1 ? c.type : `${c.type}#${n}` };
  });
}

export const DASHBOARD_APPLY_EVENT = 'studio:dashboard-apply';
export const DASHBOARD_APPLIED_EVENT = 'studio:dashboard-applied';

/** Plain-language observations computed from the rows currently on screen - used when no AI narrative is available. */
function buildLocalInsights(rows: any[], metrics: { name: string; average: number; count: number }[]): string[] {
  const insights = [`${rows.length.toLocaleString()} records are in the current view.`];
  for (const m of metrics.filter(m => m.count > 0).slice(0, 2)) {
    let min = Infinity, max = -Infinity;
    for (const r of rows) {
      const v = Number(r[m.name]);
      if (!isNaN(v)) { if (v < min) min = v; if (v > max) max = v; }
    }
    insights.push(`${m.name} averages ${fmt(m.average)}, ranging from ${fmt(min)} to ${fmt(max)}.`);
  }
  return insights;
}

// The cards the dashboard can draw (the chart builder adds as many of each as you like).
const COMPONENT_LIST = [
  'KPI Cards', 'Bar Chart', 'Line Chart', 'Area Chart', 'Pie Chart', 'Scatter Plot',
  'Histogram', 'Box Plot', 'Heatmap Correlation Matrix', 'Data Table',
];
const CARD_NAME: Record<string, string> = { 'KPI Cards': 'Key numbers', 'Heatmap Correlation Matrix': 'Correlation', 'Pie Chart': 'Donut' };

const PROBLEM_TYPES = [
  'Customer Churn Analysis', 'Sales Performance', 'Delivery and Logistics', 
  'Financial Risk', 'Marketing Campaign Analysis', 'HR and Workforce Analytics', 
  'Customer Segmentation', 'Demand Forecasting'
];

export default function IntelligentDashboardLayer({ dataset, mlResult, datasetId = null }: any) {
  const pinTarget = React.useContext(PinTargetContext);
  const { pins, heads: pinHeads } = usePins(datasetId ?? pinTarget.datasetId);
  // While the dashboard is being built (or couldn't be), pins still show, as a list.
  const pinFallback = <PinnedResults dataset={dataset} datasetId={datasetId ?? pinTarget.datasetId} versionId={pinTarget.versionId} />;
  const { expertMode } = usePipelineContext();
  const { 
    filteredData, setFilteredData, 
    insightBannerData, setInsightBannerData,
    layout, setLayout,
    categoryFilters, numericSlicers,
    config, setConfig,
    activeComponents, setActiveComponents 
  } = useDashboardContext();

  const [loadingConfig, setLoadingConfig] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [copiedInsights, setCopiedInsights] = useState(false);
  const [insightsAreAi, setInsightsAreAi] = useState(true);
  // How many rows the insights were written for, so stale AI text is flagged.
  const [insightsRowCount, setInsightsRowCount] = useState<number | null>(null);
  const [customProblem, setCustomProblem] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  // Colours: kept with the dashboard (saved dashboards keep theirs) and remembered for this dataset.
  const paletteKey = `dash-palette:${datasetId ?? dataset.filename}`;
  function storedPalette(): PaletteChoice | undefined { try { const v = JSON.parse(localStorage.getItem(paletteKey) || 'null'); return v?.id ? v : undefined; } catch { return undefined; } }
  const palette: PaletteChoice = config?.palette ?? storedPalette() ?? { id: 'system' };
  const setPalette = (choice: PaletteChoice) => {
    setConfig({ ...(config ?? {}), palette: choice });
    try { localStorage.setItem(paletteKey, JSON.stringify(choice)); } catch { /* private window */ }
  };
  const colours = paletteStyle(palette);
  const custom = palette.id === 'custom' ? (palette.colors ?? []) : (paletteColors(palette).length ? paletteColors(palette) : ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF2D55', '#30B0C7']).slice(0, 6);
  const [builder, setBuilder] = useState<{ open: boolean; spec: ChartSpec | null }>({ open: false, spec: null });
  const presentRef = React.useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useState(false);
  useEffect(() => {
    const on = () => setPresenting(document.fullscreenElement === presentRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const present = () => { const el = presentRef.current; if (!el) return; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else el.requestFullscreen?.().catch(() => {}); };

  // Derive dataset profile 
  const datasetProfile = useMemo(() => {
    return {
      rowCount: dataset.rows.length,
      columnCount: dataset.columns.length,
      columns: dataset.columns.map((c: any) => ({
        name: c.name,
        type: c.type,
        min: c.statistics?.min,
        max: c.statistics?.max,
        uniqueValues: c.statistics?.uniqueCount
      })),
      mlTarget: mlResult ? mlResult.target ?? null : null
    };
  }, [dataset, mlResult]);

  // The dashboard is designed by the studio's chart rules from your columns (the
  // same designer the agents use): instant, and the same every time. No AI call.
  const runAutoConfig = (problemOverride?: string) => {
    setConfigError(null);
    try {
      const design = designDashboard(dataset, { focus: problemOverride || customProblem || undefined }, mlResult ?? null);
      const comps = withIds(design.recommendedComponents);
      setConfig({ ...design, recommendedComponents: comps, designedBy: 'rules', palette: config?.palette ?? storedPalette() });
      setActiveComponents(comps.map((c: any) => c.id));
      if (design.layout) setLayout(design.layout as any);
    } catch (e: any) {
      console.error('Failed to design the dashboard', e);
      setConfigError(e?.message || 'The dashboard couldn’t be designed from this data.');
    }
  };

  // Agents design dashboards too (docs/AGENTS_PLAN.md §6): a design arrives as an
  // event, is applied like any configuration, and the dashboard replies with
  // the charts that actually rendered — that reply is the agent's check.
  const { setCategoryFilters, setNumericSlicers, kpis: currentKpis, setKpis } = useDashboardContext();
  const initialLoadDone = React.useRef(false);
  // When the agents last applied a design; a slower AI suggestion must not overwrite it.
  const agentDesignedAt = React.useRef(0);
  const pendingAgentDesign = React.useRef<any>(null);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const applyAgentDesign = React.useRef((_detail: any) => {});
  // Kept current after each render (it reads the latest filters).
  React.useLayoutEffect(() => { applyAgentDesign.current = (detail: any) => {
    const { design, filters, kpis } = detail ?? {};
    // KPIs from an imported workbook join the user's own (same name replaces).
    if (Array.isArray(kpis) && kpis.length) {
      const names = new Set(kpis.map((k: any) => k.name));
      setKpis([...currentKpis.filter(k => !names.has(k.name)), ...kpis]);
    }
    if (design?.recommendedComponents) {
      const comps = withIds(design.recommendedComponents);
      agentDesignedAt.current = Date.now();
      setConfig({ ...design, recommendedComponents: comps, palette: design.palette ?? config?.palette });
      setActiveComponents(comps.map((c: any) => c.id));
      if (design.layout) setLayout(design.layout);
    }
    if (filters) setCategoryFilters({ ...categoryFilters, ...filters });
    // Number ranges: { column: { min?, max? } } keeps rows between them (a null range clears it).
    if (detail?.ranges) setNumericSlicers(prev => {
      const next = { ...prev };
      for (const [col, r] of Object.entries(detail.ranges as Record<string, { min?: number; max?: number } | null>)) {
        const c = dataset.columns.find((x: any) => x.name === col);
        if (!c || !r) { delete next[col]; continue; }
        const lo = c.statistics?.min ?? 0, hi = c.statistics?.max ?? 0;
        next[col] = { min: lo, max: hi, currentMin: r.min ?? lo, currentMax: r.max ?? hi };
      }
      return next;
    });
    // Reply once the new charts are on screen.
    let tries = 0;
    const want = design?.recommendedComponents ? withIds(design.recommendedComponents).filter((c: any) => c.type !== 'Filters Panel').map((c: any) => slug(c.id)) : [];
    const reply = () => {
      const rendered = [...document.querySelectorAll<HTMLElement>('[data-agent^="dash-chart-"]:not([data-agent$="-menu"])')].map(el => el.dataset.agent!.slice('dash-chart-'.length));
      if (want.every((w: string) => rendered.includes(w)) || ++tries > 60) {
        window.dispatchEvent(new CustomEvent(DASHBOARD_APPLIED_EVENT, { detail: { rendered, expected: want } }));
      } else requestAnimationFrame(reply);
    };
    requestAnimationFrame(reply);
  }; });

  // Agents design dashboards too (docs/AGENTS_PLAN.md §6): a design arrives as an
  // event and is applied like any configuration (after the dashboard's own first
  // load, so a reopened saved dashboard doesn't replace it). The dashboard replies
  // with the charts that actually rendered — that reply is the agent's check.
  useEffect(() => {
    const onApply = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!initialLoadDone.current && detail?.design) { pendingAgentDesign.current = detail; return; }
      applyAgentDesign.current(detail);
    };
    window.addEventListener(DASHBOARD_APPLY_EVENT, onApply);
    return () => window.removeEventListener(DASHBOARD_APPLY_EVENT, onApply);
  }, []);

  // A saved dashboard for this dataset is reopened; otherwise AI suggests one.
  const handleInitialLoad = (openedSaved: boolean) => {
    if (initialLoadDone.current) return;
    initialLoadDone.current = true;
    if (pendingAgentDesign.current) {
      const d = pendingAgentDesign.current;
      pendingAgentDesign.current = null;
      applyAgentDesign.current(d);
      return;
    }
    if (!openedSaved && !config) runAutoConfig();
  };

  // Update filtered data based on filters & slicers
  useEffect(() => {
    let _data = [...dataset.rows];
    
    // Categorical 
    for (const [col, activeVals] of Object.entries(categoryFilters as Record<string, string[]>)) {
      if (activeVals.length > 0) {
        _data = _data.filter((r: any) => {
          const val = r[col] === undefined || r[col] === null ? 'Unknown' : String(r[col]);
          return activeVals.includes(val);
        });
      }
    }

    // Numeric slicers (simulating logic)
    for (const [col, slicer] of Object.entries(numericSlicers as Record<string, any>)) {
      _data = _data.filter((r: any) => {
        const val = Number(r[col]);
        if (isNaN(val)) return true; // skip non-numbers
        return val >= (slicer.currentMin ?? -Infinity) && val <= (slicer.currentMax ?? Infinity);
      });
    }

    setFilteredData(_data);
  }, [dataset, categoryFilters, numericSlicers]);

  const getColsForComp = (id: string) => {
    const type = baseType(id);
    const aiRec = config?.recommendedComponents?.find((c: any) => (c.id ?? c.type) === id) ?? config?.recommendedComponents?.find((c: any) => c.type === type && !c.id);
    if (aiRec && aiRec.columnsToUse && aiRec.columnsToUse.length > 0) return aiRec.columnsToUse;

    // Identifier columns (CustomerID, ...) make meaningless axes, so defaults skip them.
    const usable = dataset.columns.filter((c:any) => !isIdentifierColumn(c, dataset.rowCount));
    const pool = usable.length > 0 ? usable : dataset.columns;
    const nums = pool.filter((c:any) => c.type === 'numeric').map((c:any) => c.name);
    // Readable breakdowns first: categories with a handful of distinct values beat 40-bar charts.
    const catCols = pool.filter((c:any) => c.type === 'categorical' || c.type === 'boolean');
    const cats = [...catCols.filter((c:any) => c.distinctCount >= 2 && c.distinctCount <= 12), ...catCols.filter((c:any) => c.distinctCount < 2 || c.distinctCount > 12)].map((c:any) => c.name);
    const all = pool.map((c:any) => c.name);
    const timeAxis = pool.find((c:any) => c.type === 'datetime')?.name || all[0] || 'Unknown';

    const safeN = (i: number) => nums[i] || all[i] || 'Unknown';
    const safeC = (i: number) => cats[i] || all[i] || 'Unknown';
    
    switch(type) {
      case 'Line Chart': return [timeAxis, safeN(0)];
      case 'Bar Chart': return [safeC(0), safeN(0)];
      case 'Pie Chart': return [safeC(0)];
      case 'Scatter Plot': return [safeN(0), safeN(1) || safeN(0), safeC(0)];
      case 'Histogram': return [safeN(0)];
      case 'Box Plot': return [safeN(0), safeC(0)];
      case 'Area Chart': return [timeAxis, safeN(0)];
      default: return [];
    }
  };

  const renderComponentWrapper = (id: string, key: any) => {
    const rec = config?.recommendedComponents?.find((c: any) => (c.id ?? c.type) === id);
    return renderSpec({ type: baseType(id) as any, title: rec?.title ?? baseType(id), columnsToUse: getColsForComp(id), aggregation: rec?.aggregation }, key);
  };

  /** Draws a chart from its settings (the dashboard's cards and the chart builder's preview). */
  const renderSpec = (spec: ChartSpec, key: any = spec.id ?? spec.type) => {
    const cols = spec.columnsToUse;
    const type = spec.type as string;
    const agg = spec.aggregation;

    switch (type) {
      case 'KPI Cards': {
        const kpiCols = config?.topKPIs && config.topKPIs.length > 0 ? config.topKPIs : dataset.columns.filter((c:any)=>c.type==='numeric').map((c:any)=>c.name);
        return (
          <div key={key} className="grid grid-cols-2 md:grid-cols-4 gap-5 sm:gap-7 w-full mb-7">
            {kpiCols.slice(0, 4).map((col: string) => (
              // @ts-ignore
              <KPICard key={col} column={col} />
            ))}
          </div>
        );
      }
      // @ts-ignore
      case 'Line Chart': return <SmartLineChart key={key} xAxisColumn={cols[0]} yAxisColumns={cols.slice(1)} aggregation={agg} />;
      // @ts-ignore
      case 'Bar Chart': return <SmartBarChart key={key} categoryColumn={cols[0]} valueColumn={cols[1] ?? ''} aggregation={agg} />;
      // @ts-ignore
      case 'Pie Chart': return <SmartPieChart key={key} categoryColumn={cols[0]} />;
      // @ts-ignore
      case 'Scatter Plot': return <SmartScatterPlot key={key} xColumn={cols[0]} yColumn={cols[1]} colorColumn={cols[2]} />;
      // @ts-ignore
      case 'Histogram': return <SmartHistogram key={key} column={cols[0]} />;
      // @ts-ignore
      case 'Heatmap Correlation Matrix': return <CorrelationHeatmap key={key} columns={cols.length > 2 ? cols : dataset.columns.filter((c:any)=>c.type==='numeric').map((c:any)=>c.name)} />;
      // @ts-ignore
      case 'Box Plot': return <SmartBoxPlot key={key} column={cols[0]} groupColumn={cols[1]} />;
      // @ts-ignore
      case 'Area Chart': return <SmartAreaChart key={key} xAxisColumn={cols[0]} yAxisColumns={cols.slice(1)} aggregation={agg} />;
      // @ts-ignore
      case 'Data Table': return <SmartDataTable key={key} columns={cols.length > 0 ? cols : dataset.columns.map((c:any)=>c.name).slice(0, 8)} />;
      default: return null;
    }
  };

  const getInsights = async () => {
    setLoadingInsights(true);
    try {
      const summary = {
         rowCount: filteredData.length,
         metrics: config?.topKPIs?.map((kpi: string) => {
           const vals = filteredData.map(d => Number(d[kpi])).filter(n => !isNaN(n));
           const sum = vals.reduce((a, b) => a + b, 0);
           return { name: kpi, average: vals.length ? (sum / vals.length) : 0, sum, count: vals.length };
         })
      };
      const response = await apiFetch('/api/dashboard/insight-banner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataStateSummary: summary })
      });
      const data = await response.json();
      if (data && Array.isArray(data.insights) && data.insights.length > 0) {
        setInsightBannerData(data.insights);
        setInsightsAreAi(true);
        setInsightsRowCount(filteredData.length);
      } else {
        // No AI narrative available (no API key, or the call returned nothing): describe the real numbers instead.
        setInsightBannerData(buildLocalInsights(filteredData, summary.metrics || []));
        setInsightsAreAi(false);
      }
    } catch (e) {
      console.error(e);
      setInsightBannerData(buildLocalInsights(filteredData, []));
      setInsightsAreAi(false);
    } finally {
      setLoadingInsights(false);
    }
  };

  useEffect(() => {
    if (config && filteredData.length > 0 && !insightBannerData) {
      getInsights();
    }
  }, [config]);

  // Built-in insights are recomputed from the rows on screen, so they follow the filters.
  const localMetrics = (config?.topKPIs ?? []).map((kpi: string) => {
    const vals = filteredData.map((d: any) => Number(d[kpi])).filter((n: number) => !isNaN(n));
    return { name: kpi, average: vals.length ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length : 0, count: vals.length };
  });
  const shownInsights: string[] | null = insightBannerData && !insightsAreAi
    ? buildLocalInsights(filteredData, localMetrics)
    : insightBannerData;

  const toolbar = <DashboardToolbar dataset={dataset} datasetId={datasetId} onInitialLoad={handleInitialLoad} />;

  if (loadingConfig) {
    return (
      <div className="flex flex-col mb-4">{toolbar}
      <div className="flex flex-col items-center justify-center p-12 bg-surface border border-separator rounded-xl">
        <Orb state="solving" size={64} label="Building your dashboard" className="mb-4" />
        <h3 className="text-sm font-semibold text-label">Building your dashboard</h3>
        <p className="text-xs text-label-3 mt-2">Choosing charts for your {dataset.columns.length} columns…</p>
      </div>
      <div className="mt-6">{pinFallback}</div>
      </div>
    );
  }

  if (configError && !config) {
    return (
      <div className="flex flex-col mb-4">{toolbar}
      <div className="flex flex-col items-center justify-center p-12 bg-surface border border-red/20 rounded-xl text-center">
        <h3 className="text-sm font-semibold text-red">The dashboard couldn’t be configured</h3>
        <p className="text-xs text-label-2 mt-2 max-w-md">{configError}</p>
        <button
          onClick={() => runAutoConfig()}
          className="mt-5 bg-label hover:opacity-90 text-canvas font-semibold text-xs py-2.5 px-5 rounded-lg transition-all"
        >
          Retry
        </button>
      </div>
      <div className="mt-6">{pinFallback}</div>
      </div>
    );
  }

  // ---- adding, editing, duplicating and removing cards
  const recs: any[] = config?.recommendedComponents ?? [];
  const nextId = (type: string) => { const used = new Set([...activeComponents, ...recs.map((r: any) => r.id ?? r.type)]); if (!used.has(type)) return type; let n = 2; while (used.has(`${type}#${n}`)) n++; return `${type}#${n}`; };
  const saveSpec = (spec: ChartSpec) => {
    const id = spec.id ?? nextId(spec.type);
    const rec = { type: spec.type, id, title: spec.title, columnsToUse: spec.columnsToUse, aggregation: spec.aggregation, questionAnswered: spec.questionAnswered };
    const exists = recs.some((r: any) => (r.id ?? r.type) === id);
    setConfig({ ...(config ?? {}), designedBy: config?.designedBy ?? 'you', recommendedComponents: exists ? recs.map((r: any) => ((r.id ?? r.type) === id ? { ...r, ...rec } : r)) : [...recs, rec] });
    if (!activeComponents.includes(id)) setActiveComponents([...activeComponents, id]);
  };
  const specOf = (id: string): ChartSpec => {
    const rec = recs.find((r: any) => (r.id ?? r.type) === id);
    return { id, type: baseType(id) as any, title: rec?.title ?? baseType(id), columnsToUse: getColsForComp(id), aggregation: rec?.aggregation, questionAnswered: rec?.questionAnswered };
  };
  // A card's name in lists: its own title, or what it shows ("MonthlyCharges by Target_Churn").
  const cardLabel = (id: string) => {
    const rec = recs.find((r: any) => (r.id ?? r.type) === id);
    return describeCard(id, getColsForComp(id), rec?.aggregation, rec?.title);
  };
  const [undoRemove, setUndoRemove] = useState<{ label: string; active: any[] } | null>(null);
  const undoTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const removeCard = (id: string) => {
    setUndoRemove({ label: cardLabel(id), active: activeComponents });
    setActiveComponents(activeComponents.filter(c => c !== id));
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoRemove(null), 7000);
  };
  // A card as a picture (PNG), at twice the screen's sharpness, without the move/resize/menu controls.
  const downloadCard = async (agent: string, name: string) => {
    const el = document.querySelector<HTMLElement>(`[data-agent="${agent}"]`);
    if (!el) return;
    const { toPng } = await import('html-to-image');
    const bg = getComputedStyle(document.body).backgroundColor;
    const url = await toPng(el, { pixelRatio: 2, backgroundColor: bg, filter: n => !(n instanceof HTMLElement && /dash-(grip|corner|menu)/.test(n.className || '')) });
    const a = document.createElement('a');
    a.href = url; a.download = `${name.replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'chart'}.png`; a.click();
  };
  const duplicateCard = (id: string) => { const s0 = specOf(id); saveSpec({ ...s0, id: undefined, title: `${s0.title} (copy)` }); };
  const addStandard = (type: string) => { const id = nextId(type); setActiveComponents([...activeComponents, id]); };

  // Every panel on the dashboard, in the order the design gave them.
  const HIDDEN = ['Filters Panel', 'Slicers Panel'];
  const gridItems: GridItem[] = activeComponents.filter(c => !HIDDEN.includes(baseType(c))).map(comp => {
    const type = baseType(comp);
    const rec = config?.recommendedComponents?.find((c: any) => (c.id ?? c.type) === comp) ?? null;
    const kind = type === 'KPI Cards' ? 'kpi' : type === 'Data Table' ? 'table' : type === 'Heatmap Correlation Matrix' ? 'wide' : 'chart';
    const agent = type === 'KPI Cards' ? 'dash-chart-kpi-cards' : type === 'Data Table' ? 'dash-chart-data-table' : type === 'Heatmap Correlation Matrix' ? 'dash-chart-heatmap-correlation-matrix' : `dash-chart-${slug(comp)}`;
    return {
      id: comp, kind, agent, title: rec?.title || cardLabel(comp),
      node: <>
        {rec?.questionAnswered && kind === 'chart' && <p className="text-xs text-label-2 mb-1.5 px-1 truncate" title={rec.questionAnswered}>{rec.questionAnswered}</p>}
        {renderComponentWrapper(comp, comp)}
      </>,
      menu: type === 'KPI Cards'
        ? [
          { label: 'Download as image', onSelect: () => downloadCard(agent, 'Key numbers'), agent: `dash-png-${slug(comp)}` },
          { label: 'Remove', danger: true, onSelect: () => removeCard(comp), agent: `dash-remove-${slug(comp)}` },
        ]
        : [
          { label: 'Edit chart…', onSelect: () => setBuilder({ open: true, spec: specOf(comp) }), agent: `dash-edit-${slug(comp)}` },
          { label: 'Duplicate', onSelect: () => duplicateCard(comp), agent: `dash-duplicate-${slug(comp)}` },
          { label: 'Download as image', onSelect: () => downloadCard(agent, rec?.title || cardLabel(comp)), agent: `dash-png-${slug(comp)}` },
          { label: 'Remove', danger: true, onSelect: () => removeCard(comp), agent: `dash-remove-${slug(comp)}` },
        ],
    };
  });

  // Pinned results (Statistics, Model, notebooks) are cards of the same grid: move and resize them like the rest.
  const allItems = [...gridItems, ...(pins ? pinGridItems(pins, dataset, pinTarget.versionId, pinHeads) : [])];

  const gridClass = layout === '2-col' ? 'grid-cols-1 lg:grid-cols-2' : layout === '3-col' ? 'grid-cols-1 lg:grid-cols-3' : 'grid-cols-1';

  const perRow = layout === 'full' ? 1 : layout === '3-col' ? 3 : 2;
  const actionBtn = 'h-9 px-3.5 rounded-full text-[14px] inline-flex items-center gap-1.5 transition-colors';
  return (
 <div className="flex flex-col mb-4 animate-fade-in relative">{toolbar}
      {/* The dashboard's actions: add a chart, customise, present; and the filters every chart follows. */}
      <div className="mb-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2" data-agent="dash-actions">
          <button type="button" className={`${actionBtn} bg-blue text-white font-semibold`} onClick={() => setBuilder({ open: true, spec: null })} data-agent="dash-add-chart"><Plus className="w-4 h-4" /> Add chart</button>
          <button type="button" className={`${actionBtn} bg-fill text-label hover:bg-fill-strong`} onClick={() => setCustomizeOpen(true)} data-agent="dash-customize"><SlidersHorizontal className="w-4 h-4" /> Customize</button>
          <button type="button" className={`${actionBtn} bg-fill text-label hover:bg-fill-strong`} onClick={present} data-agent="dash-present"><Maximize2 className="w-4 h-4" /> Present</button>
        </div>
        <FilterBar dataset={dataset} />
      </div>
      {pins && !pins.length && <PinsHint />}

      <div ref={presentRef} style={colours} data-agent="dash-canvas" className={presenting ? 'dash-presenting bg-canvas overflow-y-auto p-6 sm:p-10' : ''}>
      {presenting && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[28px] font-bold tracking-[-0.02em] text-label font-sans">{config?.detectedProblem || 'Dashboard'}</h2>
          <div className="flex items-center gap-3"><FilterBar dataset={dataset} /><button type="button" onClick={present} className="h-9 px-4 rounded-full bg-fill text-[14px] text-label">Exit</button></div>
        </div>
      )}
      {/* Insight Banner */}
      {shownInsights && (
        <AiPanel as="div" design="sunset" label={insightsAreAi ? 'AI insights' : 'Summary'} className="mb-6 group">
          <div className="absolute top-3 right-3 flex gap-1">
            <button onClick={getInsights} className="btn btn-icon w-8 h-8" title="Refresh insights" aria-label="Refresh insights">
              {loadingInsights ? <Orb state="composing" label="Writing insights" /> : <RefreshCw className="w-4 h-4" />}
            </button>
            <button onClick={() => { navigator.clipboard.writeText(shownInsights.join('\n')); setCopiedInsights(true); setTimeout(()=>setCopiedInsights(false), 2000); }} className="bg-fill hover:bg-fill-strong p-1.5 rounded text-blue" title="Copy">
              {copiedInsights ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex items-start gap-4">
            <div>
              <h3 className="card-title mb-2">{insightsAreAi ? 'AI insights' : 'Key insights'}</h3>
              {insightsAreAi && insightsRowCount !== null && insightsRowCount !== filteredData.length && (
                <p className="-mt-1 mb-2 text-xs text-orange">
                  Written for {insightsRowCount.toLocaleString()} rows; the filters now show {filteredData.length.toLocaleString()}. Refresh to update.
                </p>
              )}
              <ul className="space-y-2">
                {shownInsights.map((item, i) => (
                  <li key={i} className="text-sm text-label flex items-start gap-2">
                    <span className="text-label-3">•</span> {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </AiPanel>
      )}

      <DashGrid storageKey={`dash-grid:${datasetId ?? dataset.filename}`} perRow={perRow} items={allItems} />
      </div>

      {undoRemove && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-3 rounded-full bg-label text-canvas pl-4 pr-1.5 py-1.5 text-[14px] shadow-xl animate-toast-in max-w-[calc(100vw-24px)]">
          <span className="truncate">Removed “{undoRemove.label}”</span>
          <button type="button" data-agent="dash-undo-remove" onClick={() => { setActiveComponents(undoRemove.active); setUndoRemove(null); }} className="h-8 px-3.5 rounded-full bg-canvas/15 font-semibold shrink-0">Undo</button>
        </div>
      )}
      <ChartBuilder open={builder.open} initial={builder.spec} dataset={dataset} onClose={() => setBuilder({ open: false, spec: null })} render={spec => renderSpec(spec, 'preview')} onSave={saveSpec} previewStyle={colours} />

      {/* Customise: a sheet that fits any screen (a drawer on wide screens, from the bottom on phones). */}
      <Sheet open={customizeOpen} onClose={() => setCustomizeOpen(false)} title="Customize" subtitle="Design for a question, lay out the cards, and choose what’s on the dashboard." agent="dash-customize-sheet">
        <div className="space-y-6">
          <Group title="Design it for" footer="The studio picks the charts for this question from your columns. Your own charts stay.">
            <Row label="Question" htmlFor="dash-problem" last={false}>
              <RowSelect id="dash-problem" value={customProblem || config?.detectedProblem || PROBLEM_TYPES[0]} onChange={e => { setCustomProblem(e.target.value); runAutoConfig(e.target.value); }} data-agent="dash-problem">
                {config?.detectedProblem && !PROBLEM_TYPES.includes(config.detectedProblem) && <option value={config.detectedProblem}>{config.detectedProblem}</option>}
                {PROBLEM_TYPES.map(p => <option key={p} value={p}>{p}</option>)}
              </RowSelect>
            </Row>
            <form className="flex items-center gap-2 pl-4 pr-3 py-2" onSubmit={e => { e.preventDefault(); runAutoConfig(); }}>
              <input type="text" placeholder="Or describe your own…" value={customProblem} onChange={e => setCustomProblem(e.target.value)} aria-label="Your own question"
                className="flex-1 min-w-0 bg-transparent text-[15px] text-label outline-none placeholder:text-label-3" data-agent="dash-problem-text" />
              <button type="submit" className="h-8 px-3.5 rounded-full bg-blue text-white text-[13px] font-semibold">Design</button>
            </form>
          </Group>
          <Group title="Layout">
            <Row label="Charts per row" last>
              <Seg<'full' | '2-col' | '3-col'> value={layout} onChange={v => setLayout(v)} agent="dash-layout" options={[{ value: 'full', label: '1' }, { value: '2-col', label: '2', agent: 'dash-layout-2' }, { value: '3-col', label: '3', agent: 'dash-layout-3' }]} />
            </Row>
          </Group>
          <Group title="Colours" footer="Every chart on this dashboard uses these colours, in order. They are saved with the dashboard.">
            {PALETTES.map(pl => {
              const on = palette.id === pl.id;
              const sw = pl.colors.length ? pl.colors.slice(0, 6) : [1, 2, 3, 4, 5, 6].map(i => `var(--chart-${i})`);
              return (
                <button key={pl.id} type="button" role="radio" aria-checked={on} onClick={() => setPalette({ id: pl.id })} data-agent={`dash-palette-${pl.id}`}
                  className="w-full flex items-center gap-3 pl-4 pr-4 min-h-[46px] text-left hover:bg-fill/40" style={{ boxShadow: 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' }}>
                  <span className="flex -space-x-1.5">{sw.map((c, i) => <i key={i} className="w-5 h-5 rounded-full ring-2 ring-raised" style={{ background: c }} />)}</span>
                  <span className="flex-1 text-[15px] text-label">{pl.name}</span>
                  {on && <Check className="w-4 h-4 text-blue" />}
                </button>
              );
            })}
            <div className="pl-4 pr-4 py-3 space-y-2">
              <span className="flex items-center justify-between text-[15px] text-label">Your own colours {palette.id === 'custom' && <Check className="w-4 h-4 text-blue" />}</span>
              <div className="flex flex-wrap gap-2">
                {custom.map((c, i) => (
                  <label key={i} className="relative w-9 h-9 rounded-full overflow-hidden ring-1 ring-label/15 cursor-pointer" style={{ background: c }} title={`Colour ${i + 1}`}>
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(c) ? c : '#007aff'} aria-label={`Colour ${i + 1}`} data-agent={`dash-colour-${i + 1}`}
                      onChange={e => { const next = [...custom]; next[i] = e.target.value; setPalette({ id: 'custom', colors: next }); }}
                      className="absolute inset-0 opacity-0 cursor-pointer" />
                  </label>
                ))}
              </div>
            </div>
          </Group>
          <Group title="On the dashboard" footer="Switch a card off to remove it. Edit or duplicate a card from its ⋯ menu.">
            {activeComponents.filter(c => !['Filters Panel', 'Slicers Panel'].includes(baseType(c))).map((c, i, arr) => (
              <Row key={c} label={cardLabel(c)} sub={CARD_NAME[baseType(c)] ?? baseType(c)} last={i === arr.length - 1}>
                <button type="button" role="switch" aria-checked="true" aria-label={`Remove ${c}`} onClick={() => removeCard(c)} data-agent={`dash-toggle-${slug(c)}`}
                  className="relative inline-flex w-[46px] h-[28px] shrink-0 rounded-full bg-green"><span className="absolute top-[2px] w-6 h-6 rounded-full bg-white shadow translate-x-[20px]" /></button>
              </Row>
            ))}
          </Group>
          <Group title="Add a standard card">
            <div className="flex flex-wrap gap-2 p-3">
              {COMPONENT_LIST.map(t => (
                <button key={t} type="button" onClick={() => addStandard(t)} data-agent={`dash-add-${slug(t)}`} className="h-8 px-3 rounded-full bg-fill text-[13.5px] text-label hover:bg-fill-strong inline-flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> {CARD_NAME[t] ?? t.replace(' Chart', '').replace(' Plot', '')}
                </button>
              ))}
            </div>
          </Group>
          <div className="space-y-3">
            <p className="px-4 text-[13px] uppercase tracking-[0.02em] text-label-2">Quick filters</p>
            <FiltersPanel dataset={dataset} />
            <SlicersPanel dataset={dataset} />
          </div>
        </div>
      </Sheet>
    </div>
  );
}
