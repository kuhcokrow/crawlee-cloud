/**
 * `crawlee-cloud abort` command
 *
 * Abort a single run (`crc abort <run-id>`) or abort all active runs —
 * both RUNNING and queued (READY) — via `crc abort --all`.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import ora from 'ora';
import { getConfig } from '../utils/config.js';

interface AbortOptions {
  all?: boolean;
  actor?: string;
  status?: string;
  org?: string;
  yes?: boolean;
}

interface AbortAllResponse {
  data: {
    abortedCount: number;
    abortedRunningCount: number;
    abortedQueuedCount: number;
    abortedRunIds: string[];
  };
}

interface AbortOneResponse {
  data: {
    id: string;
    status: string;
  };
}

/**
 * Map CLI `--status` option to API `statuses` array.
 * Defaults to both READY (queued) and RUNNING.
 */
export function resolveAbortStatuses(statusOption?: string): Array<'READY' | 'RUNNING'> {
  const normalized = (statusOption ?? 'all').trim().toLowerCase();
  if (normalized === 'all') return ['READY', 'RUNNING'];
  if (normalized === 'running') return ['RUNNING'];
  if (normalized === 'queued' || normalized === 'ready') return ['READY'];
  throw new Error(
    `Invalid --status "${statusOption ?? ''}". Expected one of: all, running, queued.`
  );
}

export const abortCommand = new Command('abort')
  .description('Abort a running/queued run or all active runs')
  .argument('[run-id]', 'Run ID to abort (omit when using --all)')
  .option('--all', 'Abort all active runs (running and queued)')
  .option('-a, --actor <actor-id>', 'Only abort runs belonging to this actor ID (with --all)')
  .option(
    '-s, --status <status>',
    'Filter statuses to abort with --all: all | running | queued',
    'all'
  )
  .option('--org <org-id>', 'Organization/team workspace ID (sends x-org-id header)')
  .option('-y, --yes', 'Skip interactive confirmation prompt')
  .action(async (runId: string | undefined, options: AbortOptions) => {
    const config = await getConfig();
    if (!config.token) {
      console.log(chalk.red('❌ Not authenticated. Run `crc login` first.'));
      process.exit(1);
    }

    const baseHeaders: Record<string, string> = {
      Authorization: `Bearer ${config.token}`,
    };
    if (options.org) {
      baseHeaders['x-org-id'] = options.org;
    }

    if (options.all === true) {
      let statuses: Array<'READY' | 'RUNNING'>;
      try {
        statuses = resolveAbortStatuses(options.status);
      } catch (err) {
        console.log(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }

      if (options.yes !== true && process.stdin.isTTY) {
        const scopeLabel = options.actor ? `for actor "${options.actor}"` : 'in this workspace';
        const statusLabel =
          statuses.length === 2
            ? 'all running and queued'
            : statuses[0] === 'RUNNING'
              ? 'all running'
              : 'all queued';
        const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
          {
            type: 'confirm',
            name: 'confirmed',
            message: `Abort ${statusLabel} runs ${scopeLabel}?`,
            default: false,
          },
        ]);
        if (!confirmed) {
          console.log(chalk.dim('Cancelled.'));
          return;
        }
      }

      const spinner = ora('Aborting active runs...').start();
      try {
        const payload: { actorId?: string; statuses: Array<'READY' | 'RUNNING'> } = { statuses };
        if (options.actor) payload.actorId = options.actor;

        const response = await fetch(`${config.apiBaseUrl}/v2/actor-runs/abort-all`, {
          method: 'POST',
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errJson = (await response.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(
            errJson?.error?.message ?? `API error: ${String(response.status)}`
          );
        }

        const json = (await response.json()) as AbortAllResponse;
        const { abortedCount, abortedRunningCount, abortedQueuedCount } = json.data;
        if (abortedCount === 0) {
          spinner.info('No active runs found to abort.');
          return;
        }

        spinner.succeed(
          `Aborted ${String(abortedCount)} run${abortedCount === 1 ? '' : 's'} ` +
            chalk.dim(
              `(${String(abortedRunningCount)} running, ${String(abortedQueuedCount)} queued)`
            )
        );
      } catch (err) {
        spinner.fail(`Failed to abort runs: ${(err as Error).message}`);
        process.exit(1);
      }
      return;
    }

    if (!runId) {
      console.log(chalk.red('❌ Specify a <run-id> or pass --all to abort all active runs.'));
      process.exit(1);
    }

    const spinner = ora(`Aborting run ${runId}...`).start();
    try {
      const response = await fetch(
        `${config.apiBaseUrl}/v2/actor-runs/${encodeURIComponent(runId)}/abort`,
        {
          method: 'POST',
          headers: baseHeaders,
        }
      );

      if (!response.ok) {
        if (response.status === 404) {
          spinner.fail(`Run "${runId}" not found or already finished.`);
          process.exit(1);
        }
        const errJson = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(errJson?.error?.message ?? `API error: ${String(response.status)}`);
      }

      const json = (await response.json()) as AbortOneResponse;
      spinner.succeed(`Run ${chalk.bold(json.data.id)} aborted (${json.data.status}).`);
    } catch (err) {
      spinner.fail(`Failed to abort run: ${(err as Error).message}`);
      process.exit(1);
    }
  });
