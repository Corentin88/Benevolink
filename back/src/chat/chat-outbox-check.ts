import type { notification_kind } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { ChatAccessService } from './chat-access.service';

/**
 * Lot 7f — revérification d'un e-mail de chat juste avant l'envoi (outbox) : droits actuels du
 * destinataire sur le salon, message encore présent (supprimé ou retiré = sans objet), préférences
 * et silencieux relus. Renvoie le code d'abandon, ou null pour envoyer.
 */
export async function chatEmailSkip(
  prisma: PrismaService,
  n: {
    user_id: number;
    kind: notification_kind;
    resource_type: string;
    resource_id: number;
  },
  now = new Date(),
): Promise<string | null> {
  if (n.kind === 'chat_digest') {
    const pref = await prisma.chat_preference.findUnique({
      where: { user_id: n.user_id },
      select: { digest: true },
    });
    return pref?.digest === 'never' ? 'PREFERENCE_OFF' : null;
  }
  let roomId: number;
  let message: {
    author_role: string;
    deleted_at: Date | null;
    removed_at: Date | null;
  } | null = null;
  if (n.resource_type === 'chat_message') {
    const row = await prisma.chat_message.findUnique({
      where: { id: n.resource_id },
      select: {
        room_id: true,
        author_role: true,
        deleted_at: true,
        removed_at: true,
      },
    });
    if (!row) return 'OBSOLETE';
    message = row;
    roomId = row.room_id;
    if (row.deleted_at || row.removed_at) return 'OBSOLETE';
  } else if (n.resource_type === 'chat_room') roomId = n.resource_id;
  else return null;

  const room = await prisma.chat_room.findUnique({
    where: { id: roomId },
    select: { event_id: true },
  });
  if (!room) return 'OBSOLETE';
  const context = (
    await new ChatAccessService(prisma).contextsFor(
      n.user_id,
      [room.event_id],
      prisma,
      now,
    )
  ).get(room.event_id);
  if (!context?.access.permissions.read) return 'NO_ACCESS';
  // Épinglage retiré avant l'envoi : sans objet
  if (n.kind === 'chat_pinned') {
    const pin = await prisma.chat_pin.findUnique({
      where: { message_id: n.resource_id },
      select: { message_id: true },
    });
    if (!pin) return 'OBSOLETE';
  }
  if (n.kind === 'chat_mention' || n.kind === 'chat_reply') {
    const [pref, state] = await Promise.all([
      prisma.chat_preference.findUnique({
        where: { user_id: n.user_id },
        select: { mention_email: true, reply_email: true },
      }),
      prisma.chat_member_state.findUnique({
        where: { room_id_user_id: { room_id: roomId, user_id: n.user_id } },
        select: { muted: true },
      }),
    ]);
    if (n.kind === 'chat_reply' && (state?.muted || !pref?.reply_email))
      return 'PREFERENCE_OFF';
    // Mention par un bénévole : préférence (activée par défaut) ; par l'équipe : systématique
    if (
      n.kind === 'chat_mention' &&
      message?.author_role === 'volunteer' &&
      pref &&
      !pref.mention_email
    )
      return 'PREFERENCE_OFF';
  }
  return null;
}
