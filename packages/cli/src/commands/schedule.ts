/**
 * `crawlee-cloud schedule` command
 *
 * Manage cron-driven Actor schedules from the terminal.
 *
 * Subcommands:
 *   crc schedule list
 *   crc schedule create <actor-id> --name <name> --cron <expr> [--timezone UTC] [--input '{}']
 *   crc schedule enable <schedule-id>
 *   crc schedule disable <schedule-id>
 *   crc schedule delete <schedule-id>
 */

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs-extra';
import ora from 'ora';
import { buildAuthHeaders, getConfig } from '../utils/config.js';

interface Schedule {
  id: string;
  actorId: string;
  name: string;
  cronExpression: string;
  timezone: string;
  isEnabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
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

export const scheduleCommand = new Command('schedule')
  .alias('schedules')
  .description('Manage cron schedules for Actors');

scheduleCommand
  .command('list')
  .alias('ls')
  .description('List schedules in the active workspace')
  .option('-n, --limit <n>', 'Max schedules to list', '50')
  .option('-j, --json', 'Output as JSON')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(async (options: { limit: string; json?: boolean; org?: string }) => {
    const config = await requireAuthConfig();
    try {
      const res = await fetch(
        `${config.apiBaseUrl}/v2/schedules?limit=${encodeURIComponent(options.limit)}`,
        { headers: buildAuthHeaders(config, options.org) }
      );
      if (!res.ok) throw new Error(await extractApiError(res));

      const json = (await res.json()) as { data: { items: Schedule[]; total: number } };
      if (options.json) {
        console.log(JSON.stringify(json.data.items, null, 2));
        return;
      }

      console.log(chalk.bold(`\nSchedules (${String(json.data.total)})\n`));
      if (json.data.items.length === 0) {
        console.log(chalk.dim('  No schedules found.'));
        console.log();
        return;
      }

      console.log(
        chalk.dim(
          `  ${'STATE'.padEnd(10)} ${'NAME'.padEnd(28)} ${'CRON'.padEnd(18)} ${'TZ'.padEnd(10)} ID`
        )
      );
      for (const s of json.data.items) {
        const state = s.isEnabled ? chalk.green('[LIVE]  ') : chalk.dim('[PAUSED]');
        console.log(
          `  ${state}   ${s.name.slice(0, 27).padEnd(28)} ${s.cronExpression.padEnd(18)} ${s.timezone.slice(0, 9).padEnd(10)} ${chalk.dim(s.id)}`
        );
      }
      console.log();
    } catch (err) {
      console.error(chalk.red(`❌ Failed to list schedules: ${(err as Error).message}`));
      process.exit(1);
    }
  });

scheduleCommand
  .command('create')
  .description('Create a new cron schedule for an Actor')
  .argument('<actor-id>', 'Target Actor ID or name')
  .requiredOption('-n, --name <name>', 'Schedule name')
  .requiredOption('-c, --cron <expression>', '5-field cron expression (e.g. "0 3 * * *")')
  .option('-t, --timezone <tz>', 'IANA timezone', 'UTC')
  .option('-i, --input <json>', 'JSON input string or path to a JSON file')
  .option('--disabled', 'Create the schedule in paused state')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(
    async (
      actorId: string,
      options: {
        name: string;
        cron: string;
        timezone: string;
        input?: string;
        disabled?: boolean;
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

      const spinner = ora(`Creating schedule "${options.name}"...`).start();
      try {
        const res = await fetch(`${config.apiBaseUrl}/v2/schedules`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildAuthHeaders(config, options.org),
          },
          body: JSON.stringify({
            actorId,
            name: options.name,
            cronExpression: options.cron,
            timezone: options.timezone,
            isEnabled: !options.disabled,
            ...(parsedInput !== undefined ? { input: parsedInput } : {}),
          }),
        });
        if (!res.ok) throw new Error(await extractApiError(res));

        const json = (await res.json()) as { data: Schedule };
        spinner.succeed(
          `Created schedule ${chalk.bold(json.data.name)} (${chalk.dim(json.data.id)}) · ${json.data.cronExpression}`
        );
      } catch (err) {
        spinner.fail(`Failed to create schedule: ${(err as Error).message}`);
        process.exit(1);
      }
    }
  );

async function setScheduleEnabled(
  scheduleId: string,
  enabled: boolean,
  org?: string
): Promise<void> {
  const config = await requireAuthConfig();
  const spinner = ora(`${enabled ? 'Enabling' : 'Disabling'} schedule ${scheduleId}...`).start();
  try {
    const res = await fetch(
      `${config.apiBaseUrl}/v2/schedules/${encodeURIComponent(scheduleId)}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(config, org),
        },
        body: JSON.stringify({ isEnabled: enabled }),
      }
    );
    if (!res.ok) throw new Error(await extractApiError(res));
    const json = (await res.json()) as { data: Schedule };
    spinner.succeed(
      `Schedule ${chalk.bold(json.data.name)} is now ${enabled ? chalk.green('enabled') : chalk.dim('paused')}.`
    );
  } catch (err) {
    spinner.fail(`Failed to update schedule: ${(err as Error).message}`);
    process.exit(1);
  }
}

scheduleCommand
  .command('enable')
  .description('Enable (resume) a schedule')
  .argument('<schedule-id>', 'Schedule ID')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(async (scheduleId: string, options: { org?: string }) => {
    await setScheduleEnabled(scheduleId, true, options.org);
  });

scheduleCommand
  .command('disable')
  .description('Disable (pause) a schedule')
  .argument('<schedule-id>', 'Schedule ID')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(async (scheduleId: string, options: { org?: string }) => {
    await setScheduleEnabled(scheduleId, false, options.org);
  });

scheduleCommand
  .command('delete')
  .alias('rm')
  .description('Delete a schedule')
  .argument('<schedule-id>', 'Schedule ID')
  .option('--org <org-id>', 'Organization/team workspace ID override')
  .action(async (scheduleId: string, options: { org?: string }) => {
    const config = await requireAuthConfig();
    const spinner = ora(`Deleting schedule ${scheduleId}...`).start();
    try {
      const res = await fetch(
        `${config.apiBaseUrl}/v2/schedules/${encodeURIComponent(scheduleId)}`,
        {
          method: 'DELETE',
          headers: buildAuthHeaders(config, options.org),
        }
      );
      if (!res.ok) throw new Error(await extractApiError(res));
      spinner.succeed(`Deleted schedule ${chalk.bold(scheduleId)}.`);
    } catch (err) {
      spinner.fail(`Failed to delete schedule: ${(err as Error).message}`);
      process.exit(1);
    }
  });
