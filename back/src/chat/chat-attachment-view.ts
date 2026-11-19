import type { Prisma } from 'prisma/generated/prisma/client';
import type { chat_attachment_status } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';

/** Vues des pièces jointes du chat (lot 7g), partagées par les messages et les fichiers. */

/** État affiché : jamais le détail du moteur antivirus, du disque ou d'un chemin. */
export function publicStatus(s: chat_attachment_status) {
  if (s === 'reserved' || s === 'quarantined') return 'scanning' as const;
  if (s === 'available') return 'available' as const;
  if (s === 'rejected' || s === 'infected') return 'rejected' as const;
  return 'deleted' as const;
}

const REJECT_LABEL: Record<string, string> = {
  INFECTED: 'Refusé par l’analyse antivirus.',
  SCAN_UNAVAILABLE:
    'Analyse antivirus impossible pendant 24 h : fichier supprimé.',
  FILE_MISSING: 'Fichier indisponible.',
  STORAGE_ERROR: 'Enregistrement impossible, réessayez.',
};

export const ATTACHMENT_SELECT = {
  id: true,
  room_id: true,
  message_id: true,
  uploader_id: true,
  original_name: true,
  extension: true,
  mime: true,
  kind: true,
  size_bytes: true,
  width: true,
  height: true,
  status: true,
  reject_reason: true,
  created_at: true,
} as const;

type AttachmentRow = Prisma.chat_attachmentGetPayload<{
  select: typeof ATTACHMENT_SELECT;
}>;

export function attachmentView(a: AttachmentRow) {
  const status = publicStatus(a.status);
  return {
    id: a.id,
    roomId: a.room_id,
    messageId: a.message_id,
    uploaderId: a.uploader_id,
    name: a.original_name,
    extension: a.extension,
    mime: a.mime,
    kind: a.kind,
    size: a.size_bytes,
    width: a.width,
    height: a.height,
    status,
    rejectReason:
      status === 'rejected'
        ? (REJECT_LABEL[a.reject_reason ?? ''] ?? 'Fichier refusé.')
        : null,
    /** Aperçu dans le navigateur (images, PDF) ; autres formats : téléchargement seul */
    previewable:
      status === 'available' && (a.kind === 'image' || a.kind === 'pdf'),
    createdAt: a.created_at,
  };
}

/** Pièces jointes de messages (vues), une requête ; messages supprimés exclus par l'appelant. */
export async function attachmentsByMessage(
  db: PrismaService | Prisma.TransactionClient,
  messageIds: number[],
) {
  const map = new Map<number, ReturnType<typeof attachmentView>[]>();
  if (messageIds.length === 0) return map;
  const rows = await db.chat_attachment.findMany({
    where: {
      message_id: { in: messageIds },
      status: { notIn: ['deleted', 'expired'] },
    },
    orderBy: { id: 'asc' },
    select: ATTACHMENT_SELECT,
  });
  for (const r of rows) {
    const list = map.get(r.message_id!) ?? [];
    list.push(attachmentView(r));
    map.set(r.message_id!, list);
  }
  return map;
}
