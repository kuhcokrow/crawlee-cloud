/**
 * `crawlee-cloud task` command
 *
 * List and execute saved Actor Tasks (reusable input & config presets).
 *
 * Subcommands:
 *   crc task list [--actor <actor-id>] [--json]
 *   crc task run <task-id> [--input '{}'] [--memory <mb>] [--timeout <secs>] [--build <tag>]
 */

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs-extra';
import ora from 'ora';
import { buildAuthHeaders, getConfig } from '../utils/config.js';

interface ActorTask {
  id: string;
  actId: string;
  actorName: string | null;
  actorTitle: string | null;
  name: string;
  title: string | null;
  options?: {
    memoryMbytes?: number;
    timeoutSecs?: number;
    build?: string;
  };
  modifiedAt: string;
}

async function requireAuthConfig() {
  const config = await getConfig();
  if (!config.token) {
    console.error(chalk.red('❌ Not authenticated. Run `crc login` first.'));
    process.exit(1);
  }
  return config;
}

async function extractApiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `API error: ${String(res.status)}`;
}

export const taskCommand = new Command('task')
  .alias('tasks')
  .description('List and run saved Actor Tasks (input & config presets)');

taskCommand
  .command('list')
  .alias('ls')
  .description('List Actor Tasks in the active workspace')
  .option('-a, --actor <actor-id>', 'Filter tasks by Actor ID')
  .option('-n, --limit <n>', 'Max tasks to list', '50')
  .option('-j, --json', 'Output as JSON')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(async (options: { actor?: string; limit: string; json?: boolean; org?: string }) => {
    const config = await requireAuthConfig();
    const qs = new URLSearchParams({ limit: options.limit });
    if (options.actor) qs.set('actorId', options.actor);

    try {
      const res = await fetch(`${config.apiBaseUrl}/v2/actor-tasks?${qs.toString()}`, {
        headers: buildAuthHeaders(config, options.org),
      });
      if (!res.ok) throw new Error(await extractApiError(res));

      const json = (await res.json()) as { data: { items: ActorTask[]; total: number } };
      if (options.json) {
        console.log(JSON.stringify(json.data.items, null, 2));
        return;
      }

      console.log(chalk.bold(`\nActor Tasks (${String(json.data.total)})\n`));
      if (json.data.items.length === 0) {
        console.log(chalk.dim('  No tasks found.'));
        console.log();
        return;
      }

      console.log(
        chalk.dim(`  ${'NAME'.padEnd(28)} ${'ACTOR'.padEnd(24)} ${'OPTIONS'.padEnd(18)} ID`)
      );
      for (const t of json.data.items) {
        const actorLabel = t.actorName || t.actId.slice(0, 12);
        const opts: string[] = [];
        if (t.options?.memoryMbytes) opts.push(`${String(t.options.memoryMbytes)}MB`);
        if (t.options?.timeoutSecs) opts.push(`${String(t.options.timeoutSecs)}s`);
        const optStr = opts.length > 0 ? opts.join('/') : 'default';
        console.log(
          `  ${t.name.slice(0, 27).padEnd(28)} ${actorLabel.slice(0, 23).padEnd(24)} ${optStr.padEnd(18)} ${chalk.dim(t.id)}`
        );
      }
      console.log();
    } catch (err) {
      console.error(chalk.red(`❌ Failed to list tasks: ${(err as Error).message}`));
      process.exit(1);
    }
  });

taskCommand
  .command('run')
  .description('Execute a saved Actor Task (with optional input/option overrides)')
  .argument('<task-id>', 'Task ID or name')
  .option('-i, --input <json>', 'JSON input override (shallow-merged with saved input) or file path')
  .option('-m, --memory <mb>', 'Override memory limit in MB')
  .option('-t, --timeout <secs>', 'Override timeout in seconds')
  .option('-b, --build <tag>', 'Override build tag')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(
    async (
      taskId: string,
      options: {
        input?: string;
        memory?: string;
        timeout?: string;
        build?: string;
        org?: string;
      }
    ) => {
      const config = await requireAuthConfig();

      let parsedInput: unknown;
      if (options.input) {
        try {
          if (options.input.trim().startsWith('{') || options.input.trim().startsWith('[')) {
            parsedInput = JSON.parse(options.input);
          } else if (await fs.pathExists(options.input)) {
            parsedInput = await fs.readJson(options.input);
          } else {
            throw new Error(`Input file not found: ${options.input}`);
          }
        } catch (err) {
          console.error(chalk.red(`❌ Invalid --input: ${(err as Error).message}`));
          process.exit(1);
        }
      }

      const payload: Record<string, unknown> = {};
      if (parsedInput !== undefined) payload.input = parsedInput;
      if (options.memory) payload.memory = parseInt(options.memory, 10);
      if (options.timeout) payload.timeout = parseInt(options.timeout, 10);
      if (options.build) payload.build = options.build;

      const spinner = ora(`Starting task ${taskId}...`).start();
      try {
        const res = await fetch(
          `${config.apiBaseUrl}/v2/actor-tasks/${encodeURIComponent(taskId)}/runs`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...buildAuthHeaders(config, options.org),
            },
            body: JSON.stringify(payload),
          }
        );
        if (!res.ok) throw new Error(await extractApiError(res));

        const json = (await res.json()) as { data: { id: string; status: string } };
        spinner.succeed(
          `Started run ${chalk.bold(json.data.id)} (${json.data.status}) — follow with ${chalk.cyan(`crc logs ${json.data.id} -f`)}`
        );
      } catch (err) {
        spinner.fail(`Failed to run task: ${(err as Error).message}`);
        process.exit(1);
      }
    }
  );
