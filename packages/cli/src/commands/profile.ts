/**
 * `crawlee-cloud profile` command.
 *
 * Switch / list / remove named profiles and configure default team workspaces.
 * A profile is a stored API URL + token (+ optional default orgId) set; one is
 * active at a time. See utils/config.ts for the persisted shape and resolution rules.
 *
 * Subcommands:
 *   crc profile list                  # show all profiles, mark active
 *   crc profile use <name>            # switch active profile
 *   crc profile set-org [org-id]      # bind default team/org workspace (or --clear)
 *   crc profile rm  <name>            # delete a profile
 *
 * Use `crc login --profile <name>` to create a new profile.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { listProfiles, useProfile, removeProfile, setProfileOrg } from '../utils/config.js';

export const profileCommand = new Command('profile')
  .description('Manage saved login profiles (multiple environments / accounts)')
  .addHelpText(
    'after',
    '\nCreate a profile with `crc login --profile <name>`. Use `crc info` to see the active profile.'
  );

profileCommand
  .command('list')
  .alias('ls')
  .description('List all profiles. The active one is marked.')
  .action(async () => {
    const profiles = await listProfiles();
    if (profiles.length === 0) {
      console.log(chalk.dim('No profiles configured. Run `crc login` to create one.'));
      return;
    }
    const namePad = Math.max(...profiles.map((p) => p.name.length), 7);
    for (const p of profiles) {
      const marker = p.active ? chalk.green('* ') : '  ';
      const name = (p.active ? chalk.green : chalk.white)(p.name.padEnd(namePad));
      const orgBadge = p.orgId ? `  ${chalk.cyan(`org:${p.orgId}`)}` : '';
      console.log(
        `${marker}${name}  ${chalk.dim(p.apiBaseUrl)}  ${chalk.dim(p.tokenPreview)}${orgBadge}`
      );
    }
  });

profileCommand
  .command('use')
  .description('Set the active profile')
  .argument('<name>', 'Profile name to switch to')
  .action(async (name: string) => {
    try {
      await useProfile(name);
      console.log(chalk.green(`✅ Active profile is now "${name}"`));
    } catch (err) {
      console.error(chalk.red(`❌ ${(err as Error).message}`));
      process.exit(1);
    }
  });

profileCommand
  .command('set-org')
  .description('Set (or clear) the default team/organization workspace ID for a profile')
  .argument('[org-id]', 'Organization ID (omit with --clear to switch back to personal workspace)')
  .option('--clear', 'Clear the default org ID (use personal workspace)')
  .option('-p, --profile <name>', 'Profile to update (defaults to active profile)')
  .action(async (orgId: string | undefined, options: { clear?: boolean; profile?: string }) => {
    try {
      if (options.clear || orgId === 'personal') {
        await setProfileOrg(undefined, options.profile);
        console.log(chalk.green('✅ Cleared default workspace (using personal workspace)'));
        return;
      }
      if (!orgId || !orgId.trim()) {
        console.error(
          chalk.red('❌ Specify an <org-id> or pass --clear to switch to personal workspace.')
        );
        process.exit(1);
      }
      await setProfileOrg(orgId.trim(), options.profile);
      console.log(chalk.green(`✅ Default workspace orgId set to "${orgId.trim()}"`));
    } catch (err) {
      console.error(chalk.red(`❌ ${(err as Error).message}`));
      process.exit(1);
    }
  });

profileCommand
  .command('rm')
  .alias('remove')
  .description('Remove a saved profile')
  .argument('<name>', 'Profile name to remove')
  .action(async (name: string) => {
    try {
      await removeProfile(name);
      console.log(chalk.green(`✅ Removed profile "${name}"`));
    } catch (err) {
      console.error(chalk.red(`❌ ${(err as Error).message}`));
      process.exit(1);
    }
  });
