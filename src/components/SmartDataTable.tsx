import React, { useState, useMemo } from 'react';
import { toCsv } from '../utils/csv';
import { compareCells } from '../utils/numeric';
import { useDashboardContext } from './DashboardContext';
import { Search, Download, ChevronLeft, ChevronRight, ArrowUpDown } from 'lucide-react';

interface SmartDataTableProps {
  columns: string[];
}

export default function SmartDataTable({ columns }: SmartDataTableProps) {
  const { filteredData } = useDashboardContext();
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDesc, setSortDesc] = useState(false);
  const [page, setPage] = useState(0);

  const PAGE_SIZE = 10;

  const processedData = useMemo(() => {
    if (!filteredData) return [];
    let _data = [...filteredData];

    if (search) {
      const lowerSearch = search.toLowerCase();
      _data = _data.filter(row => 
        Object.values(row).some(v => String(v).toLowerCase().includes(lowerSearch))
      );
    }

    if (sortCol) {
      // Numbers by value, text naturally, empty cells last in both directions.
      _data.sort((a, b) => compareCells(a[sortCol], b[sortCol], sortDesc));
    }

    return _data;
  }, [filteredData, search, sortCol, sortDesc]);

  const totalPages = Math.ceil(processedData.length / PAGE_SIZE);
  const paginatedData = processedData.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDesc(!sortDesc);
    } else {
      setSortCol(col);
      setSortDesc(false);
    }
  };

  const exportCSV = () => {
    if (processedData.length === 0) return;
    // 0 and false are values, not blanks (the old `row[c] || ''` dropped them).
    const csvContent = toCsv(columns, processedData);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `export_${Date.now()}.csv`;
    link.click();
  };

  return (
    <div className="card p-4 sm:p-4 flex flex-col min-h-[300px]">
      <div className="flex justify-between items-center gap-3 mb-4">
        <h3 className="text-sm font-semibold tracking-tight text-label shrink-0">Data</h3>
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative min-w-0">
            <Search className="w-3.5 h-3.5 text-label-3 absolute left-2 top-2" />
            <input
              type="text"
              placeholder="Search data..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              className="w-full min-w-0 sm:w-auto bg-well border border-separator text-xs text-label rounded-lg pl-7 pr-3 py-1.5 focus:outline-none focus:border-blue"
            />
          </div>
          <button onClick={exportCSV} className="shrink-0 bg-fill hover:bg-fill-strong text-label p-1.5 rounded-lg transition-colors" title="Export CSV" aria-label="Export CSV">
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto rounded-lg border border-separator bg-well custom-scrollbar">
        <p className="sr-only" aria-live="polite">{sortCol ? `Sorted by ${sortCol}, ${sortDesc ? 'descending' : 'ascending'}` : ''}</p>
        <table className="w-full text-left border-collapse text-[11px] text-label">
          <thead className="bg-surface sticky top-0 z-10 shadow-sm">
            <tr>
              {columns.map(col => (
                <th key={col} scope="col" className="p-0 font-medium text-label-2 border-b border-separator"
                  aria-sort={sortCol === col ? (sortDesc ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" onClick={() => handleSort(col)}
                    className="w-full p-2 flex items-center justify-between gap-2 text-left hover:bg-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue transition-colors"
                    title={`Sort by ${col}`}>
                    {col}
                    <ArrowUpDown aria-hidden="true" className={`w-3 h-3 ${sortCol === col ? 'text-blue' : 'text-label-3'}`} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginatedData.map((row, i) => (
              <tr key={i} className="hover:bg-fill transition-colors border-b border-separator last:border-0 pointer-events-none">
                {columns.map(col => (
                  <td key={col} className="p-2 whitespace-nowrap overflow-hidden text-ellipsis max-w-[150px] pointer-events-auto" title={String(row[col] || '')}>
                    {row[col] !== null && row[col] !== undefined ? String(row[col]) : ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
         {paginatedData.length === 0 && (
          <div className="text-center p-8 text-label-3 text-xs">No records found.</div>
        )}
      </div>

      <div className="flex items-center justify-between mt-3 text-xs text-label-2">
        <div>Showing {page * PAGE_SIZE + 1} - {Math.min((page + 1) * PAGE_SIZE, processedData.length)} of {processedData.length} records</div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0}
            className="p-1 bg-fill rounded disabled:opacity-50 hover:bg-fill-strong"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            className="p-1 bg-fill rounded disabled:opacity-50 hover:bg-fill-strong"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
