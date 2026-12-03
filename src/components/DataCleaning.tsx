/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Trash2, RotateCcw, CheckCircle, Plus, Minus, AlertTriangle, X, Undo2, Check, Droplet, Columns3, Rows3, Type as TypeIcon, Filter, Copy, Sigma, Merge, Table2, ShieldCheck, Workflow } from 'lucide-react';
import MoreCleanTools, { type Tab as MoreTab } from './MoreCleanTools';
import CleanTable, { type ColumnAction } from './clean/CleanTable';
import { countDuplicateRows, describeChange, diffDatasets, type DataChange } from './clean/diff';
import { Dataset, CleaningOperation } from '../types';
import DeepQualityAudit from './DeepQualityAudit';
import MethodPanel from './stats/MethodPanel';
import { usePipelineContext } from '../contexts/PipelineContext';
import { describeCleaningOperation } from '../utils/cleaningOperations';
import { isIdentifierColumn } from '../utils/csvParser';
import {
  AppliedOperation, DeriveTransform, OperationError, OperationId, OperationParams, OperationResult, applyOperation,
} from '../operations/registry';

interface DataCleaningProps {
  dataset: Dataset;
  onUpdateDataset: (updated: Dataset, operation?: AppliedOperation, summary?: string) => void;
  onResetOriginal: () => void;
  /** The saved dataset this version belongs to (for its quality rules). */
  datasetId?: string | null;
  activeVersionId?: string | null;
  /** Steps back to the previous version, when there is one. */
  onUndo?: () => void;
  canUndo?: boolean;
}

export default function DataCleaning({ dataset, onUpdateDataset, onResetOriginal, datasetId = null, activeVersionId = null, onUndo, canUndo = false }: DataCleaningProps) {
  const { expertMode, setCleaningSteps } = usePipelineContext();
  // Start the fill tool on a column that actually has gaps.
  const [selectedCol, setSelectedCol] = useState((dataset.columns.find(c => c.missingCount > 0) ?? dataset.columns[0])?.name || '');
  const [imputeStrategy, setImputeStrategy] = useState<'mean' | 'median' | 'zero' | 'mode'>(() => (dataset.columns.find(c => c.name === selectedCol)?.type === 'numeric' ? 'mean' : 'mode'));
  // Text columns can only take the most common value; switch to it when such a column is chosen.
  useEffect(() => {
    if (dataset.columns.find(c => c.name === selectedCol)?.type !== 'numeric') setImputeStrategy('mode');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCol]);
  const [operations, setOperations] = useState<CleaningOperation[]>([]);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Mirror the real, locally-tracked operations into shared context so other
  // stages (e.g. the ETL Code Exporter in Reports) can reference what was
  // actually done to this dataset, instead of guessing or hardcoding it.
  useEffect(() => {
    setCleaningSteps(operations);
  }, [operations, setCleaningSteps]);

  // States for Adding Column
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<'numeric' | 'categorical' | 'boolean'>('categorical');
  const [newColDefault, setNewColDefault] = useState('');

  // States for Deleting Row
  const [deleteIndexInput, setDeleteIndexInput] = useState('');

  // States for Group By
  const [groupByCol, setGroupByCol] = useState(dataset.columns[0]?.name || '');
  const [aggCol, setAggCol] = useState(dataset.columns[0]?.name || '');
  const [aggFunc, setAggFunc] = useState<'count' | 'sum' | 'mean' | 'min' | 'max'>('count');
  const [groupByResult, setGroupByResult] = useState<{ key: string; val: number }[] | null>(null);

  // States for Feature Engineering Studio
  const [feLabelOrder, setFeLabelOrder] = useState<'frequency' | 'alphabetical'>('frequency');
  const [feTransform, setFeTransform] = useState<'log' | 'sqrt' | 'square' | 'minmax' | 'standard' | 'interaction_mul' | 'interaction_div' | 'onehot' | 'labelencode'>('log');
  const [feSourceColA, setFeSourceColA] = useState(dataset.columns[0]?.name || '');
  const [feSourceColB, setFeSourceColB] = useState(dataset.columns[1]?.name || dataset.columns[0]?.name || '');
  const [feNewColName, setFeNewColName] = useState('');
  const [feResultDetails, setFeResultDetails] = useState<{msg: string, reason: string} | null>(null);

  // Sync columns structure when it updates
  React.useEffect(() => {
    if (dataset.columns.length > 0) {
      const names = dataset.columns.map(c => c.name);
      if (!names.includes(selectedCol)) {
        setSelectedCol(names[0]);
      }
      if (!names.includes(groupByCol)) {
        setGroupByCol(names[0]);
      }
      if (!names.includes(aggCol)) {
        setAggCol(names[0]);
      }
      if (!names.includes(feSourceColA)) {
        setFeSourceColA(names[0]);
      }
      if (!names.includes(feSourceColB)) {
        setFeSourceColB(names[1] || names[0]);
      }
    }
  }, [dataset.columns]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const triggerSuccess = (msg: string) => {
    setErrorMsg(null);
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  // Every change runs through the shared operation registry, so the Clean
  // step, the assistant and saved history all compute it the same way.
  const runOperation = <K extends OperationId>(
    op: K,
    params: OperationParams[K],
    record: Omit<CleaningOperation, 'id'>,
  ): OperationResult | null => {
    try {
      const result = applyOperation(dataset, op, params);
      setOperations(prev => [...prev, { id: crypto.randomUUID(), ...record }]);
      onUpdateDataset(result.dataset, { op, params } as AppliedOperation, result.summary);
      triggerSuccess(result.summary);
      return result;
    } catch (err) {
      if (err instanceof OperationError) {
        setErrorMsg(err.message);
        return null;
      }
      throw err;
    }
  };

  // 1. DROP COLUMN
  const handleDropColumn = (colName: string) => {
    runOperation('drop_columns', { columns: [colName] }, { type: 'drop_column', column: colName, params: {} });
  };

  // 2. FILL MISSING VALUE
  const handleImputation = () => {
    if (!selectedCol) return;
    const col = dataset.columns.find(c => c.name === selectedCol);
    // Mean and median only make sense for numbers; text columns use the most common value.
    const strategy = col && col.type !== 'numeric' && imputeStrategy !== 'mode' ? 'mode' : imputeStrategy;
    const result = runOperation('fill_missing', { column: selectedCol, strategy }, {
      type: 'fill_missing', column: selectedCol, params: { strategy },
    });
    if (result) {
      const used = result.dataset.columns.find(c => c.name === selectedCol);
      setOperations(prev => prev.map((op, i) => i === prev.length - 1 ? { ...op, params: { strategy, missingBefore: col?.missingCount, missingAfter: used?.missingCount } } : op));
    }
  };

  // 3. ADD COLUMN
  const handleAddColumn = () => {
    const name = newColName.trim();
    const result = runOperation('add_column', { name, type: newColType, value: newColDefault === '' ? null : newColDefault }, {
      type: 'type_convert', column: name, params: { action: 'add_column', type: newColType, defaultValue: newColDefault },
    });
    if (result) {
      setNewColName('');
      setNewColDefault('');
    }
  };

  // 4. ADD NEW ROW
  const handleAddNewRow = () => {
    runOperation('add_row', {}, { type: 'add_row', column: '', params: { rowIndex: dataset.rows.length } });
  };

  // 5. DELETE ROW BY INDEX
  const handleDeleteRow = (index: number) => {
    runOperation('delete_rows', { indices: [index] }, { type: 'delete_row', column: '', params: { index } });
  };

  // 6. GROUP BY AND AGGREGATE
  const calculateGroupBy = () => {
    if (!groupByCol) return;
    
    const groups: Record<string, number[]> = {};
    dataset.rows.forEach(row => {
      const gKey = String(row[groupByCol] !== null && row[groupByCol] !== undefined && row[groupByCol] !== '' ? row[groupByCol] : 'N/A');
      if (!groups[gKey]) {
        groups[gKey] = [];
      }
      if (aggCol) {
        const val = row[aggCol];
        const numericVal = Number(val);
        if (!isNaN(numericVal) && val !== null && val !== '') {
          groups[gKey].push(numericVal);
        } else {
          groups[gKey].push(0);
        }
      } else {
        groups[gKey].push(1);
      }
    });

    const summary = Object.entries(groups).map(([key, vals]) => {
      let aggregatedVal = 0;
      if (aggFunc === 'count') {
        aggregatedVal = vals.length;
      } else if (aggFunc === 'sum') {
        aggregatedVal = vals.reduce((a, b) => a + b, 0);
      } else if (aggFunc === 'mean') {
        aggregatedVal = vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
      } else if (aggFunc === 'min') {
        aggregatedVal = vals.length > 0 ? vals.reduce((a, b) => (a < b ? a : b), vals[0]) : 0;
      } else if (aggFunc === 'max') {
        aggregatedVal = vals.length > 0 ? vals.reduce((a, b) => (a > b ? a : b), vals[0]) : 0;
      }
      return { key, val: parseFloat(aggregatedVal.toFixed(2)) };
    });

    summary.sort((a, b) => (typeof b.val === 'number' && typeof a.val === 'number' ? b.val - a.val : 0));
    setGroupByResult(summary);
    triggerSuccess(`Computed group aggregation metrics on "${groupByCol}".`);
  };

  const FE_REASONS: Record<string, string> = {
    log: 'A log transform compresses right-skewed data, bringing large values closer together.',
    sqrt: 'A square root handles right-skewed data less aggressively than log; useful for counts.',
    square: 'Squaring stretches the spread of values and emphasises large ones.',
    minmax: 'Min–max scaling maps values onto 0–1 using the column’s real minimum and maximum, without changing the shape.',
    standard: 'Standardising gives the column a mean of 0 and a standard deviation of 1, so features share a scale.',
    interaction_mul: `Multiplying ${feSourceColA} by ${feSourceColB} captures their combined effect.`,
    interaction_div: `Dividing ${feSourceColA} by ${feSourceColB} creates a ratio feature.`,
    onehot: 'Each category became its own 1/0 column, which models that need numbers can use.',
    labelencode: 'Each category became one whole number (most common = 0), in a single column models can use; best for tree models or ordered categories.',
  };

  const handleApplyFeatureEngineering = () => {
    if (!feSourceColA) return;
    let result: OperationResult | null;
    if (feTransform === 'labelencode') {
      result = runOperation('label_encode', { column: feSourceColA, order: feLabelOrder, name: feNewColName.trim() || undefined }, {
        type: 'type_convert', column: feSourceColA, params: { action: 'labelencode', newColumn: feNewColName.trim() || `${feSourceColA}_code` },
      });
    } else if (feTransform === 'onehot') {
      const before = new Set(dataset.columns.map(c => c.name));
      result = runOperation('one_hot_encode', { column: feSourceColA, prefix: feNewColName.trim() || undefined }, {
        type: 'type_convert', column: feSourceColA, params: { action: 'onehot' },
      });
      if (result) {
        const added = result.dataset.columns.map(c => c.name).filter(n => !before.has(n));
        setOperations(prev => prev.map((op, i) => i === prev.length - 1 ? { ...op, params: { action: 'onehot', newColumns: added } } : op));
      }
    } else {
      const transform: DeriveTransform =
        feTransform === 'interaction_mul' ? 'multiply' : feTransform === 'interaction_div' ? 'divide' : feTransform;
      const before = new Set(dataset.columns.map(c => c.name));
      result = runOperation('derive_column', {
        source: feSourceColA,
        transform,
        other: transform === 'multiply' || transform === 'divide' ? feSourceColB : undefined,
        name: feNewColName.trim() || undefined,
      }, { type: 'type_convert', column: feSourceColA, params: { action: feTransform } });
      if (result) {
        const added = result.dataset.columns.map(c => c.name).find(n => !before.has(n));
        setOperations(prev => prev.map((op, i) => i === prev.length - 1 ? { ...op, params: { action: feTransform, newColumn: added } } : op));
      }
    }
    if (result) {
      setFeNewColName('');
      setFeResultDetails({ msg: result.summary, reason: FE_REASONS[feTransform] });
    }
  };

  const resetAll = () => {
    setOperations([]);
    setGroupByResult(null);
    onResetOriginal();
    triggerSuccess('Dataset completely restored to original raw state.');
  };


  // ---------------------------------------------------------------- the new Clean workspace
  type ToolId = 'fill' | 'columns' | 'rows' | 'features' | MoreTab;
  const TOOLS: { id: ToolId; label: string; icon: React.ElementType; agent: string }[] = [
    { id: 'fill', label: 'Fill gaps', icon: Droplet, agent: 'clean-tool-fill' },
    { id: 'columns', label: 'Columns', icon: Columns3, agent: 'clean-tool-columns' },
    { id: 'rows', label: 'Rows', icon: Rows3, agent: 'clean-tool-rows' },
    { id: 'standardise', label: 'Tidy & types', icon: TypeIcon, agent: 'more-tab-standardise' },
    { id: 'filter', label: 'Filter', icon: Filter, agent: 'more-tab-filter' },
    { id: 'duplicates', label: 'Duplicates', icon: Copy, agent: 'more-tab-duplicates' },
    { id: 'features', label: 'Features', icon: Sigma, agent: 'clean-tool-features' },
    { id: 'combine', label: 'Combine', icon: Merge, agent: 'more-tab-combine' },
    { id: 'summarise', label: 'Summarise', icon: Table2, agent: 'more-tab-summarise' },
    { id: 'rules', label: 'Rules', icon: ShieldCheck, agent: 'more-tab-rules' },
    { id: 'workflows', label: 'Workflows', icon: Workflow, agent: 'more-tab-workflows' },
  ];
  const MORE: MoreTab[] = ['standardise', 'filter', 'duplicates', 'rules', 'combine', 'summarise', 'workflows'];
  const [tool, setTool] = useState<ToolId>(() => (dataset.columns.some(c => c.missingCount > 0) ? 'fill' : 'columns'));

  // What the last change did, from whichever tool (or agent) made it: shown in the table.
  const [change, setChange] = useState<DataChange | null>(null);
  const prevData = useRef(dataset);
  useEffect(() => {
    const before = prevData.current;
    prevData.current = dataset;
    if (before === dataset) return;
    if (before.filename !== dataset.filename) { setChange(null); return; }
    setChange(diffDatasets(before, dataset));
  }, [dataset]);
  // A previewed change (not applied yet), shown in the table in orange.
  const [previewAfter, setPreviewAfter] = useState<Dataset | null>(null);
  const previewChange = useMemo(() => (previewAfter ? diffDatasets(dataset, previewAfter) : null), [previewAfter, dataset]);

  // Health: real counts from the table.
  const health = useMemo(() => {
    const cells = Math.max(1, dataset.rows.length * dataset.columns.length);
    const empty = dataset.columns.reduce((a, c) => a + c.missingCount, 0);
    return { complete: 1 - empty / cells, empty, dups: countDuplicateRows(dataset) };
  }, [dataset]);

  // One combined version for several fixes, so "Fix all" is one step to undo.
  const applyMany = (steps: { op: OperationId; params: any }[], label: string) => {
    try {
      let ds = dataset;
      const done: string[] = [];
      for (const st of steps) { const r = applyOperation(ds, st.op as any, st.params); ds = r.dataset; done.push(r.summary); }
      setOperations(prev => [...prev, { id: crypto.randomUUID(), type: 'registry', column: '', params: { summary: label, op: 'workflow', steps } }]);
      onUpdateDataset(ds, steps.length === 1 ? ({ op: steps[0].op, params: steps[0].params } as AppliedOperation) : undefined, `${label}: ${done.join(' ')}`);
      triggerSuccess(label);
    } catch (err) {
      if (err instanceof OperationError) setErrorMsg(err.message); else throw err;
    }
  };

  type Issue = { key: string; title: string; note: string; action: string; agent: string; tone: 'orange' | 'red'; run: () => void; fix?: { op: OperationId; params: any } };
  const issues: Issue[] = [];
  const rowsN = Math.max(1, dataset.rows.length);
  for (const c of dataset.columns) {
    if (c.missingCount > 0) {
      const strategy = c.type === 'numeric' ? 'median' : 'mode';
      const fix = { op: 'fill_missing' as OperationId, params: { column: c.name, strategy } };
      issues.push({ key: `m-${c.name}`, title: `${c.name}: ${c.missingCount.toLocaleString()} empty ${c.missingCount === 1 ? 'cell' : 'cells'}`, note: `${((c.missingCount / rowsN) * 100).toFixed(1)} % of rows · fill with the ${c.type === 'numeric' ? 'median' : 'most common value'}`,
        action: 'Fill', agent: `attention-fill-${c.name}`, tone: c.missingCount / rowsN > 0.2 ? 'red' : 'orange', fix, run: () => applyMany([fix], `Filled the gaps in ${c.name}`) });
    }
  }
  if (health.dups > 0) {
    const fix = { op: 'remove_duplicates' as OperationId, params: {} };
    issues.push({ key: 'dups', title: `${health.dups.toLocaleString()} repeated ${health.dups === 1 ? 'row' : 'rows'}`, note: 'Exact copies of an earlier row', action: 'Remove', agent: 'attention-dups', tone: 'orange', fix, run: () => applyMany([fix], 'Removed repeated rows') });
  }
  for (const c of dataset.columns) {
    if (isIdentifierColumn(c, dataset.rowCount)) issues.push({ key: `id-${c.name}`, title: `${c.name} looks like an ID`, note: 'A different value on every row: it can mislead a model', action: 'Remove', agent: `attention-remove-${c.name}`, tone: 'orange', run: () => handleDropColumn(c.name) });
    else if (c.distinctCount <= 1 && dataset.rowCount > 1) issues.push({ key: `k-${c.name}`, title: `${c.name} has a single value`, note: 'It can’t tell rows apart', action: 'Remove', agent: `attention-remove-${c.name}`, tone: 'orange', run: () => handleDropColumn(c.name) });
  }
  // "Fix all" fills gaps and removes repeated rows; it never drops columns on its own.
  const fixable = issues.filter(i => i.fix);
  const fixAll = () => applyMany(fixable.map(i => i.fix!), fixable.length === 1 ? fixable[0].title.replace(/:.*/, '') + ' fixed' : `Fixed ${fixable.length} issues`);

  // A column header's actions, through the same operation registry.
  const columnAction = (column: string, a: ColumnAction) => {
    const reg = (op: OperationId, params: any, type: CleaningOperation['type'] = 'registry') => runOperation(op as any, params, { type, column, params: { ...params, op } });
    switch (a.kind) {
      case 'fill': { const col = dataset.columns.find(c => c.name === column); reg('fill_missing', { column, strategy: col?.type !== 'numeric' ? 'mode' : a.strategy }, 'fill_missing'); break; }
      case 'tidy': reg('standardize_text', { column, trim: true, collapseSpaces: true, case: 'none' }); break;
      case 'type': reg('convert_type', { column, to: a.to }, 'type_convert'); break;
      case 'rename': reg('rename_column', { from: column, to: a.to }); break;
      case 'onehot': reg('one_hot_encode', { column }); break;
      case 'label': reg('label_encode', { column, order: 'frequency' }); break;
      case 'derive': reg('derive_column', { source: column, transform: a.transform }); break;
      case 'drop': handleDropColumn(column); break;
      case 'replace': setTool('standardise'); break;
    }
  };

  const columnOptions = (withType = false) =>
    dataset.columns.map(c => (
      <option key={c.name} value={c.name}>
        {c.name}{withType ? ` (${c.type})` : ''}
      </option>
    ));

  return (
    <div className="space-y-8" id="cleaning_module">
      {errorMsg && (
        <div role="alert" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-raised shadow-xl px-4 py-2.5 text-sm font-medium text-red animate-toast-in">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {errorMsg}
          <button type="button" onClick={() => setErrorMsg(null)} className="ml-1 -mr-1 p-0.5 rounded-full hover:bg-fill" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Confirmation — a brief, unobtrusive toast. */}
      {successMsg && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-raised shadow-xl px-4 py-2.5 text-sm font-medium text-label animate-toast-in"
        >
          <CheckCircle className="w-4 h-4 text-green shrink-0" />
          {successMsg}
        </div>
      )}

      {/* 1 · Data health: how complete the table is, what needs fixing, and a one-tap fix. */}
      <section aria-label="Data health" data-agent="area-attention" className="rounded-[28px] p-5 sm:p-7 overflow-hidden relative bg-raised" style={{ boxShadow: 'var(--elevation-2, var(--elevation-1))' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)] gap-6 lg:gap-10 items-center">
          <div className="flex items-center gap-5">
            <HealthRing value={health.complete} />
            <div>
              <p className="text-[13px] font-semibold text-label-2">Data health</p>
              <p className="text-[28px] sm:text-[34px] leading-[1.05] font-bold tracking-[-0.02em] text-label">{issues.length === 0 ? 'Ready to analyse' : `${issues.length} ${issues.length === 1 ? 'thing' : 'things'} to fix`}</p>
              <p className="mt-1 text-[13px] text-label-2 tabular-nums">{dataset.rows.length.toLocaleString()} rows · {dataset.columns.length} columns · {health.empty.toLocaleString()} empty {health.empty === 1 ? 'cell' : 'cells'} · {health.dups.toLocaleString()} repeated {health.dups === 1 ? 'row' : 'rows'}</p>
              {fixable.length > 0 && (
                <button type="button" onClick={fixAll} data-agent="clean-fix-all"
                  className="mt-3 h-10 px-5 rounded-full bg-blue text-white text-[15px] font-semibold inline-flex items-center gap-2 active:scale-[0.98] transition-transform">
                  <Check className="w-4 h-4" /> Fix {fixable.length === 1 ? 'it' : `all ${fixable.length}`}
                </button>
              )}
            </div>
          </div>
          {issues.length > 0 ? (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {issues.map(it => (
                <li key={it.key} className="flex items-center gap-3 rounded-[16px] bg-fill/50 pl-4 pr-2 py-2.5">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${it.tone === 'red' ? 'bg-red' : 'bg-orange'}`} />
                  <span className="flex-1 min-w-0"><span className="block text-[14.5px] text-label truncate">{it.title}</span><span className="block text-[12px] text-label-2 truncate">{it.note}</span></span>
                  <button type="button" data-agent={it.agent} onClick={it.run} className={`h-8 px-3.5 rounded-full text-[13.5px] font-semibold bg-raised shrink-0 ${it.action === 'Remove' ? 'text-red' : 'text-blue'}`}>{it.action}</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-[15px] text-label-2"><CheckCircle className="w-5 h-5 text-green" /> No empty cells, repeated rows, ID-like or single-value columns.</p>
          )}
        </div>
      </section>

      {/* 2 · The live table beside the tools. */}
      <section aria-label="Your data" className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-5 items-start">
        <div className="card p-0 overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
            <div>
              <h2 className="text-[20px] font-semibold text-label font-sans">Your data</h2>
              <p className="text-[12.5px] text-label-2">Click a column’s name for its actions. Every change is a new version you can undo.</p>
            </div>
            <div className="flex gap-2">
              {onUndo && (
                <button type="button" onClick={onUndo} className="h-9 px-3.5 rounded-full bg-fill text-[14px] text-label inline-flex items-center gap-1.5 disabled:opacity-40" disabled={!canUndo} title="Go back to the previous version" data-agent="clean-undo">
                  <Undo2 className="w-4 h-4" /> Undo
                </button>
              )}
              <button type="button" onClick={resetAll} className="h-9 px-3.5 rounded-full bg-fill text-[14px] text-label inline-flex items-center gap-1.5 disabled:opacity-40" disabled={operations.length === 0}>
                <RotateCcw className="w-4 h-4" /> Original
              </button>
            </div>
          </div>
          {(previewChange || change) && (
            <div className={`mx-4 mt-3 flex items-center gap-2.5 rounded-[12px] px-3.5 py-2.5 text-[13.5px] animate-fade-in ${previewChange ? 'bg-orange/12' : 'bg-green/12'}`} role="status" aria-live="polite" data-agent="clean-change">
              <span className={`w-2 h-2 rounded-full shrink-0 ${previewChange ? 'bg-orange' : 'bg-green'}`} />
              <span className="flex-1 min-w-0 text-label"><span className="font-semibold">{previewChange ? 'Preview' : 'Just changed'}:</span> {describeChange((previewChange ?? change)!)}{previewChange ? ' · apply it in the panel' : ''}</span>
              {!previewChange && <button type="button" className="text-label-3 hover:text-label" aria-label="Hide" onClick={() => setChange(null)}><X className="w-4 h-4" /></button>}
            </div>
          )}
          <CleanTable dataset={dataset} change={change} preview={previewAfter && previewChange ? { dataset: previewAfter, change: previewChange } : null}
            onAction={columnAction} onDeleteRow={handleDeleteRow} />
        </div>

        <aside className="clean-inspector card p-4 sm:p-5 xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)] xl:overflow-y-auto" data-agent="area-more-tools" aria-label="Cleaning tools">
          <div className="grid grid-cols-4 gap-1.5" role="tablist">
            {TOOLS.map(t => {
              const Icon = t.icon, on = tool === t.id;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={on} data-agent={t.agent} onClick={() => setTool(t.id)}
                  className={`flex flex-col items-center gap-1 rounded-[12px] px-1 py-2.5 text-[11.5px] leading-tight transition-colors ${on ? 'bg-blue text-white' : 'text-label hover:bg-fill/70'}`}>
                  <Icon className={`w-5 h-5 ${on ? 'text-white' : 'text-blue'}`} strokeWidth={1.75} />
                  <span className="text-center">{t.label}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-5 pt-5 border-t border-separator">
            <div hidden={tool !== 'fill'}>
          {/* Fill missing values */}
          <div className="flex flex-col">
            <h3 className="card-title" data-agent="area-fill">Fill missing values</h3>
            <p className="mt-1 text-sm text-label-2">Replace empty cells in a column with a sensible value.</p>

            <div className="mt-5 space-y-4 flex-1">
              <div>
                <label className="field-label" htmlFor="impute-col">Column</label>
                <select
                  id="impute-col"
                  data-agent="fill-column"
                  value={selectedCol}
                  onChange={(e) => setSelectedCol(e.target.value)}
                  className="input"
                >
                  {dataset.columns.map(c => (
                    <option key={c.name} value={c.name}>
                      {c.name} — {c.missingCount === 0 ? 'no missing values' : `${c.missingCount} missing`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="field-label">Fill with</span>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'mean', title: 'Average', desc: 'Mean of the column' },
                    { key: 'median', title: 'Median', desc: 'Middle value' },
                    { key: 'zero', title: 'Zero', desc: 'Set empty cells to 0' },
                    { key: 'mode', title: 'Most common', desc: 'Best for categories' },
                  ].map((strategy) => (
                    <button
                      key={strategy.key}
                      type="button"
                      data-agent={`fill-strategy-${strategy.key}`}
                      aria-pressed={imputeStrategy === strategy.key}
                      onClick={() => setImputeStrategy(strategy.key as any)}
                      className="option"
                    >
                      <span className="block text-sm font-medium text-label">{strategy.title}</span>
                      <span className="block text-xs text-label-2 mt-0.5">{strategy.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button type="button" data-agent="fill-apply" onClick={handleImputation} className="btn btn-primary w-full mt-5">
              Fill Missing Values
            </button>
          </div>

            </div>
            <div hidden={tool !== 'columns'} className="space-y-8">
          {/* Remove columns */}
          <div className="flex flex-col">
            <h3 className="card-title" data-agent="area-remove-columns">Remove columns</h3>
            <p className="mt-1 text-sm text-label-2">
              Drop IDs and anything that won’t help the analysis. IDs can mislead a model.
            </p>

            <ul className="mt-5 -mx-2 flex-1 max-h-[420px] overflow-y-auto divide-y divide-separator">
              {dataset.columns.map(col => {
                const isId = isIdentifierColumn(col, dataset.rowCount);
                return (
                  <li key={col.name} className="flex items-center justify-between gap-3 px-2 py-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-sm text-label truncate">{col.name}</span>
                      {isId && <span className="tag bg-orange/12 text-orange">Looks like an ID</span>}
                    </span>
                    <button
                      type="button"
                      data-agent={`remove-column-${col.name}`}
                      onClick={() => handleDropColumn(col.name)}
                      className="btn btn-icon w-8 h-8 text-red hover:text-red hover:bg-red/10 shrink-0"
                      title={`Remove ${col.name}`}
                      aria-label={`Remove column ${col.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Add a column */}
          <div className="flex flex-col">
            <h3 className="card-title">Add a column</h3>
            <p className="mt-1 text-sm text-label-2">Create a new column with the same starting value in every row.</p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 content-start">
              <div>
                <label className="field-label" htmlFor="new-col-name">Name</label>
                <input
                  id="new-col-name"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="TenureInYears"
                  className="input"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="new-col-type">Type</label>
                <select
                  id="new-col-type"
                  value={newColType}
                  onChange={(e) => setNewColType(e.target.value as any)}
                  className="input"
                >
                  <option value="categorical">Categorical</option>
                  <option value="numeric">Numeric</option>
                  <option value="boolean">Boolean</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="new-col-default">Starting value</label>
                <input
                  id="new-col-default"
                  value={newColDefault}
                  onChange={(e) => setNewColDefault(e.target.value)}
                  placeholder="0, Unknown, or true"
                  className="input"
                />
              </div>
            </div>

            <button type="button" onClick={handleAddColumn} className="btn btn-secondary w-full mt-5">
              <Plus className="w-4 h-4" /> Add Column
            </button>
          </div>

            </div>
            <div hidden={tool !== 'rows'}>
          {/* Rows */}
          <div className="flex flex-col">
            <h3 className="card-title">Add or remove rows</h3>
            <p className="mt-1 text-sm text-label-2">
              Append an empty row, or delete one by its number in the preview.
            </p>

            <div className="mt-5 space-y-4 flex-1">
              <button type="button" onClick={handleAddNewRow} className="btn btn-secondary w-full">
                <Plus className="w-4 h-4" /> Add Empty Row
              </button>

              <form
                className="flex items-end gap-3 pt-4 border-t border-separator"
                onSubmit={(e) => {
                  e.preventDefault();
                  const idx = parseInt(deleteIndexInput);
                  if (!isNaN(idx)) {
                    handleDeleteRow(idx);
                    setDeleteIndexInput('');
                  }
                }}
              >
                <div className="flex-1">
                  <label className="field-label" htmlFor="delete-row">Row number</label>
                  <input
                    id="delete-row"
                    type="number"
                    min={0}
                    value={deleteIndexInput}
                    onChange={(e) => setDeleteIndexInput(e.target.value)}
                    placeholder="0"
                    className="input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={deleteIndexInput === '' || isNaN(parseInt(deleteIndexInput))}
                  className="btn bg-red/10 text-red hover:bg-red/15 shrink-0"
                >
                  <Minus className="w-4 h-4" /> Delete Row
                </button>
              </form>
            </div>
          </div>

            </div>
            <div hidden={tool !== 'features'}>
          {/* Feature engineering (Expert) */}
          {(
            <div className="flex flex-col">
              <h3 className="card-title">Engineer a feature</h3>
              <p className="mt-1 text-sm text-label-2">
                Scale, transform or combine columns to give a model stronger signals.
              </p>

              <div className="mt-5 space-y-4 flex-1">
                <div>
                  <label className="field-label" htmlFor="fe-transform">Transform</label>
                  <select
                    id="fe-transform"
                    value={feTransform}
                    onChange={(e) => setFeTransform(e.target.value as any)}
                    className="input"
                  >
                    <option value="log">Natural log — ln(x + 1)</option>
                    <option value="sqrt">Square root — √x</option>
                    <option value="square">Square — x²</option>
                    <option value="minmax">Min–max scale to 0–1</option>
                    <option value="standard">Standardize (z-score)</option>
                    <option value="interaction_mul">Multiply two columns (A × B)</option>
                    <option value="interaction_div">Divide two columns (A ÷ B)</option>
                    <option value="onehot">One-hot encode categories</option>
                    <option value="labelencode">Label encode categories (one number each)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="field-label" htmlFor="fe-col-a">Column A</label>
                    <select id="fe-col-a" value={feSourceColA} onChange={(e) => setFeSourceColA(e.target.value)} className="input">
                      {columnOptions(true)}
                    </select>
                  </div>

                  {(feTransform === 'interaction_mul' || feTransform === 'interaction_div') ? (
                    <div>
                      <label className="field-label" htmlFor="fe-col-b">Column B</label>
                      <select id="fe-col-b" value={feSourceColB} onChange={(e) => setFeSourceColB(e.target.value)} className="input">
                        {dataset.columns.filter(c => c.name !== feSourceColA).map(c => (
                          <option key={c.name} value={c.name}>{c.name} ({c.type})</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="field-label" htmlFor="fe-name">New column name <span className="font-normal text-label-3">Optional</span></label>
                      <input
                        id="fe-name"
                        type="text"
                        value={feNewColName}
                        onChange={(e) => setFeNewColName(e.target.value)}
                        placeholder="Generated automatically"
                        className="input"
                      />
                    </div>
                  )}
                </div>

                {feTransform === 'labelencode' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-label-2">
                    <label htmlFor="fe-label-order" className="font-medium">Numbering</label>
                    <select id="fe-label-order" data-agent="fe-label-order" value={feLabelOrder} onChange={e => setFeLabelOrder(e.target.value as 'frequency' | 'alphabetical')} className="input !w-auto !py-1 text-xs">
                      <option value="frequency">Most common first (0, 1, 2 …)</option>
                      <option value="alphabetical">Alphabetical</option>
                    </select>
                    <span>Keeps “{feSourceColA}” and adds one number column. Best for tree models; use one-hot for linear models.</span>
                  </div>
                )}
                {feTransform === 'onehot' && (
                  <p className="text-xs text-label-2 leading-relaxed">
                    Each distinct value in “{feSourceColA}” becomes its own true/false column. Recommended for
                    tree-based and linear models.
                  </p>
                )}

                {feResultDetails && (
                  <div className="rounded-xl bg-green/10 px-3 py-2.5 animate-fade-in">
                    <p className="flex items-start gap-2 text-sm font-medium text-label">
                      <CheckCircle className="w-4 h-4 text-green mt-0.5 shrink-0" />
                      {feResultDetails.msg}
                    </p>
                    <p className="mt-1 pl-6 text-xs text-label-2 leading-relaxed">{feResultDetails.reason}</p>
                  </div>
                )}
              </div>

              <button type="button" onClick={handleApplyFeatureEngineering} className="btn btn-secondary w-full mt-5">
                Apply Transform
              </button>
            </div>
          )}
            </div>
            <div hidden={!MORE.includes(tool as MoreTab)}>
              <MoreCleanTools bare tab={MORE.includes(tool as MoreTab) ? (tool as MoreTab) : 'standardise'}
                dataset={dataset}
                datasetId={datasetId}
                activeVersionId={activeVersionId}
                onPreview={setPreviewAfter}
                onApply={(result, applied) => {
                  setOperations(prev => [...prev, { id: crypto.randomUUID(), type: 'registry', column: '', params: { summary: result.summary, op: applied?.op ?? 'workflow' } }]);
                  onUpdateDataset(result.dataset, applied, result.summary);
                  triggerSuccess(result.summary);
                }}
              />
            </div>
          </div>
        </aside>
      </section>

      <section aria-labelledby="deep-heading" className="space-y-6">
        <div>
          <h2 id="deep-heading" className="section-title">Deeper checks</h2>
          <p className="mt-1 text-sm text-label-2">A full quality audit, and checks the engine runs on every row: profile, data rules, unusual values, personal data and masking, preparation recipes.</p>
        </div>
        <DeepQualityAudit dataset={dataset} />
        <MethodPanel group="quality" dataset={dataset} />
      </section>
    </div>
  );
}

/** How complete the table is, as a ring (Apple Activity style), from the real share of filled cells. */
function HealthRing({ value }: { value: number }) {
  const r = 38, c = 2 * Math.PI * r, pct = Math.round(value * 1000) / 10;
  const colour = value >= 0.99 ? 'var(--color-green, #34c759)' : value >= 0.9 ? 'var(--color-orange, #ff9500)' : 'var(--color-red, #ff3b30)';
  return (
    <div className="relative w-[96px] h-[96px] shrink-0" role="img" aria-label={`${pct} % of cells filled`}>
      <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90">
        <circle cx="48" cy="48" r={r} fill="none" stroke="currentColor" strokeWidth="10" className="text-fill" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={colour} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.25,.1,.25,1)' }} />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[18px] font-semibold tabular-nums text-label leading-none" style={{ fontFamily: '"SF Pro Rounded", ui-rounded, -apple-system, BlinkMacSystemFont, sans-serif' }}>{pct >= 99.95 ? '100' : pct}%</span>
        <span className="text-[10px] text-label-2 mt-0.5">filled</span>
      </span>
    </div>
  );
}
