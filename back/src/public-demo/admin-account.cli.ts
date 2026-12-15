import 'reflect-metadata';
import { manageAdminAccount } from './admin-account';
import { CommandError, runPrivateCommand } from './private-command';

void runPrivateCommand(async (prisma, args) => {
  const [action] = args;
  if (args.length !== 1 || (action !== 'create' && action !== 'recover'))
    throw new CommandError('Action attendue parmi create et recover.');
  if (process.stdin.isTTY)
    throw new CommandError(
      'Transmettez les identifiants sur l’entrée standard depuis une saisie masquée.',
    );

  let payload = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    payload += String(chunk);
    if (Buffer.byteLength(payload) > 4096)
      throw new CommandError('Entrée trop volumineuse.');
  }
  let input: unknown;
  try {
    input = JSON.parse(payload);
  } catch {
    throw new CommandError('Entrée JSON invalide.');
  }
  await manageAdminAccount(prisma, action, input);
  console.log(
    action === 'create' ? 'Administrateur créé.' : 'Accès mis à jour.',
  );
});
