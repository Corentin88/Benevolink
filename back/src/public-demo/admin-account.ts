import { isEmail, isStrongPassword } from 'class-validator';
import type { PrismaService } from 'prisma/prisma.service';
import { hashSecret } from 'src/auth/password';
import { PASSWORD_RULES } from 'src/user/dto/create-user.dto';
import { isDemoAddress } from './demo-address';
import { CommandError, lockPrivateCommands } from './private-command';

export async function manageAdminAccount(
  prisma: PrismaService,
  action: 'create' | 'recover',
  input: unknown,
) {
  if (!input || typeof input !== 'object')
    throw new CommandError('Entrée JSON invalide.');
  const { mail, password, firstName, lastName } = input as Record<
    string,
    unknown
  >;
  const email = typeof mail === 'string' ? mail.trim() : '';
  if (email.length > 100 || !isEmail(email) || isDemoAddress(email))
    throw new CommandError('Adresse e-mail invalide.');
  if (
    typeof password !== 'string' ||
    password.length > 256 ||
    !isStrongPassword(password, { ...PASSWORD_RULES, minLength: 16 })
  )
    throw new CommandError('Utilisez un mot de passe de 16 à 256 caractères.');
  const first = typeof firstName === 'string' ? firstName.trim() : '';
  const last = typeof lastName === 'string' ? lastName.trim() : '';
  if (
    action === 'create' &&
    (!first || !last || first.length > 50 || last.length > 50)
  )
    throw new CommandError(
      'Prénom et nom requis, 50 caractères maximum chacun.',
    );

  const hashed = await hashSecret(password);
  await prisma.$transaction(async (tx) => {
    await lockPrivateCommands(tx);
    if (action === 'create') {
      if (await tx.user.count({ where: { role: 'admin' } }))
        throw new CommandError('Un compte administrateur existe déjà.');
      if (await tx.user.count({ where: { mail: email } }))
        throw new CommandError('Cette adresse appartient déjà à un compte.');
      await tx.user.create({
        data: {
          mail: email,
          password: hashed,
          role: 'admin',
          profil: { create: { first_name: first, last_name: last } },
        },
        select: { id: true },
      });
      return;
    }

    // Même verrou utilisateur que les changements de mot de passe et d'adresse.
    const [target] = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM \`user\`
      WHERE mail = ${email} AND role = 'admin' AND demo_key IS NULL
        AND suspended_at IS NULL AND deleted_at IS NULL
      FOR UPDATE`;
    if (!target) throw new CommandError('Administrateur actif introuvable.');
    await tx.user.update({
      where: { id: target.id },
      data: { password: hashed, refreshToken: null },
      select: { id: true },
    });
    await tx.user_token.updateMany({
      where: { user_id: target.id, used_at: null },
      data: { used_at: new Date() },
    });
  });
}
