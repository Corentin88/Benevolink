import { maintainDemoCatalog } from './demo-catalog';
import { CommandError, runPrivateCommand } from './private-command';

void runPrivateCommand(async (prisma, args) => {
  const [action, write] = args;
  if (
    (action !== 'initialize' && action !== 'renew') ||
    args.length > 2 ||
    (write !== undefined && write !== '--apply')
  )
    throw new CommandError(
      'Usage : demo-catalog.cli.js initialize|renew [--apply]',
    );

  const apply = write === '--apply';
  const result = await maintainDemoCatalog(prisma, {
    initialize: action === 'initialize',
    apply,
  });
  console.log(
    JSON.stringify(
      { mode: apply ? 'application' : 'simulation', ...result },
      null,
      2,
    ),
  );
});
