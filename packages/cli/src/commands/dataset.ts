/**
 * `crawlee-cloud dataset` command
 *
 * Export dataset items to JSON, CSV, or JSONL (stdout or file).
 *
 * Subcommands:
 *   crc dataset export <dataset-id> [--format json|csv|jsonl] [-o file] [--limit N] [--offset N]
 */

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs-extra';
import ora from 'ora';
import { buildAuthHeaders, getConfig } from '../utils/config.js';

export type ExportFormat = 'json' | 'csv' | 'jsonl';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str =
    typeof value === 'object'
      ? JSON.stringify(value)
      : String(value as string | number | boolean | bigint | symbol);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Format an array of dataset items as JSON, JSONL, or RFC-4180 CSV.
 * For CSV, computes the ordered union of all keys across items so heterogeneous
 * records never drop columns.
 */
export function formatDatasetItems(items: unknown[], format: ExportFormat): string {
  if (format === 'json') {
    return JSON.stringify(items, null, 2);
  }
  if (format === 'jsonl') {
    return items.map((item) => JSON.stringify(item)).join('\n');
  }
  if (format === 'csv') {
    if (items.length === 0) return '';
    const columns: string[] = [];
    const seen = new Set<string>();
    let hasObjectRow = false;

    for (const item of items) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        hasObjectRow = true;
        for (const key of Object.keys(item as Record<string, unknown>)) {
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

  throw new Error(`Unsupported format "${String(format)}". Expected json, csv, or jsonl.`);
}

export const datasetCommand = new Command('dataset').description(
  'Inspect and export dataset items'
);

datasetCommand
  .command('export')
  .description('Export items from a dataset as JSON, CSV, or JSONL')
  .argument('<dataset-id>', 'Dataset ID or name')
  .option('-f, --format <format>', 'Output format: json | csv | jsonl', 'json')
  .option('-o, --output <file>', 'Write output to file instead of stdout')
  .option('-l, --limit <n>', 'Maximum number of items to export')
  .option('--offset <n>', 'Number of items to skip from the start')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(
    async (
      datasetId: string,
      options: {
        format: string;
        output?: string;
        limit?: string;
        offset?: string;
        org?: string;
      }
    ) => {
      const format = options.format.trim().toLowerCase() as ExportFormat;
      if (format !== 'json' && format !== 'csv' && format !== 'jsonl') {
        console.error(
          chalk.red(`❌ Unsupported format "${options.format}". Use json, csv, or jsonl.`)
        );
        process.exit(1);
      }

      const config = await getConfig();
      if (!config.token) {
        console.error(chalk.red('❌ Not authenticated. Run `crc login` first.'));
        process.exit(1);
      }

      const qs = new URLSearchParams();
      if (options.limit) qs.set('limit', options.limit);
      if (options.offset) qs.set('offset', options.offset);

      const spinner = options.output
        ? ora(`Exporting dataset ${datasetId} (${format})...`).start()
        : null;

      try {
        const url = `${config.apiBaseUrl}/v2/datasets/${encodeURIComponent(datasetId)}/items${
          qs.toString() ? `?${qs.toString()}` : ''
        }`;
        const res = await fetch(url, {
          headers: buildAuthHeaders(config, options.org),
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(errJson?.error?.message ?? `API error: ${String(res.status)}`);
        }

        const raw: unknown = await res.json();
        const items = Array.isArray(raw)
          ? raw
          : ((raw as { data?: { items?: unknown[] } })?.data?.items ?? []);

        const formatted = formatDatasetItems(items, format);

        if (options.output) {
          await fs.outputFile(options.output, formatted + (formatted ? '\n' : ''), 'utf8');
          spinner?.succeed(
            `Exported ${String(items.length)} item${items.length === 1 ? '' : 's'} to ${chalk.bold(options.output)}`
          );
        } else {
          process.stdout.write(formatted + (formatted ? '\n' : ''));
        }
      } catch (err) {
        if (spinner) {
          spinner.fail(`Failed to export dataset: ${(err as Error).message}`);
        } else {
          console.error(chalk.red(`❌ Failed to export dataset: ${(err as Error).message}`));
        }
        process.exit(1);
      }
    }
  );
