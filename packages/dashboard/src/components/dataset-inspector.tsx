'use client';

import { useEffect, useMemo, useState } from 'react';
import { FileJson, Search, X } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';

export type DatasetExportFormat = 'json' | 'csv' | 'jsonl';

function stringifyValue(value: unknown, pretty = false): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'symbol') return value.toString();
  return pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = stringifyValue(value, false);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Format dataset records as JSON, JSONL, or RFC-4180 CSV (with union of all keys).
 */
export function formatDatasetExport(items: unknown[], format: DatasetExportFormat): string {
  if (format === 'json') {
    return JSON.stringify(items, null, 2);
  }
  if (format === 'jsonl') {
    return items.map((item) => JSON.stringify(item)).join('\n');
  }
  if (items.length === 0) return '';
  const columns: string[] = [];
  const seen = new Set<string>();
  let hasObjectRow = false;

  for (const item of items) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      hasObjectRow = true;
      for (const key of Object.keys(item)) {
        if (!seen.has(key)) {
          seen.add(key);
          columns.push(key);
        }
      }
    }
  }

  if (!hasObjectRow) {
    return ['value', ...items.map((v) => escapeCsvCell(v))].join('\n');
  }

  const header = columns.map((c) => escapeCsvCell(c)).join(',');
  const rows = items.map((item) => {
    const obj =
      item && typeof item === 'object' && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};
    return columns.map((col) => escapeCsvCell(obj[col])).join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * Trigger a browser download of dataset items in JSON, CSV, or JSONL format.
 */
export function downloadDatasetItems(
  items: unknown[],
  format: DatasetExportFormat,
  baseFilename: string
): void {
  const content = formatDatasetExport(items, format);
  const blob = new Blob([content + (content ? '\n' : '')], {
    type: 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseFilename}.${format}`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
}

/**
 * Slide-over JSON row inspector drawer for inspecting truncated/nested dataset items.
 */
export function RowInspectorDrawer({
  item,
  rowNumber,
  onClose,
}: {
  item: unknown;
  rowNumber: number | null;
  onClose: () => void;
}) {
  if (rowNumber === null) return null;
  return (
    <RowInspectorDrawerBody key={rowNumber} item={item} rowNumber={rowNumber} onClose={onClose} />
  );
}

function RowInspectorDrawerBody({
  item,
  rowNumber,
  onClose,
}: {
  item: unknown;
  rowNumber: number;
  onClose: () => void;
}) {
  const [fieldQuery, setFieldQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const prettyJson = useMemo(() => {
    try {
      return JSON.stringify(item, null, 2);
    } catch {
      return String(item);
    }
  }, [item]);

  const entries = useMemo(() => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const all = Object.entries(item as Record<string, unknown>);
    const q = fieldQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(([k, v]) => {
      const valStr = v === null || v === undefined ? '' : stringifyValue(v, false);
      return k.toLowerCase().includes(q) || valStr.toLowerCase().includes(q);
    });
  }, [item, fieldQuery]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-label={`Record #${rowNumber} inspector`}
        className="w-full max-w-xl h-full bg-card border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-150"
      >
        <header className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3 shrink-0 bg-surface-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileJson className="h-4 w-4 text-signal shrink-0" />
            <div className="min-w-0">
              <p className="eyebrow leading-none">RECORD INSPECTOR</p>
              <h3 className="text-[14px] font-mono text-foreground mt-1 leading-none">
                Row #{rowNumber.toLocaleString()}
              </h3>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <CopyButton value={prettyJson} label="Record JSON" variant="button" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="h-7 w-7 grid place-items-center border border-border rounded-sm text-muted-foreground hover:text-foreground hover:border-signal/40"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {entries && (
          <div className="px-5 py-2.5 border-b border-border bg-secondary/20 shrink-0">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={fieldQuery}
                onChange={(e) => setFieldQuery(e.target.value)}
                placeholder="Filter fields or values..."
                className="w-full h-7 pl-8 pr-7 bg-input border border-border rounded-sm text-[11px] font-mono text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-signal/60"
              />
              {fieldQuery && (
                <button
                  type="button"
                  onClick={() => setFieldQuery('')}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto p-5 space-y-4">
          {entries ? (
            entries.length === 0 ? (
              <p className="font-mono text-[11px] text-muted-foreground text-center py-8">
                [ NO MATCHING FIELDS ]
              </p>
            ) : (
              <dl className="space-y-3">
                {entries.map(([key, val]) => {
                  const isObj = typeof val === 'object' && val !== null;
                  const formatted = stringifyValue(val, isObj);
                  const isUrl = typeof val === 'string' && /^https?:\/\/\S+$/i.test(val.trim());
                  return (
                    <div
                      key={key}
                      className="border border-border/70 rounded-sm bg-background/50 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <dt className="font-mono text-[10px] tracking-wider uppercase text-muted-foreground">
                          {key}
                        </dt>
                        <CopyButton value={formatted} label={key} />
                      </div>
                      <dd className="font-mono text-[12px] text-foreground break-all">
                        {isObj ? (
                          <pre className="whitespace-pre-wrap text-[11px] bg-secondary/40 p-2 rounded-sm overflow-x-auto">
                            {formatted}
                          </pre>
                        ) : isUrl ? (
                          <a
                            href={val}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-signal hover:underline break-all"
                          >
                            {formatted}
                          </a>
                        ) : (
                          <span className="whitespace-pre-wrap">{formatted}</span>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )
          ) : (
            <pre className="font-mono text-[12px] text-foreground whitespace-pre-wrap break-all bg-background/60 border border-border rounded-sm p-4">
              {prettyJson}
            </pre>
          )}
        </div>
      </aside>
    </div>
  );
}
