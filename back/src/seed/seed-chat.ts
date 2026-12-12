/**
 * Salons d'événements par les services réels du chat (7b-7i) : messages, réponses, mentions
 * (@personne, @mission, @Tous), annonces avec accusés, épinglage, réactions, lectures, silencieux,
 * pièces jointes, signalements (équipe et administration), retrait, avertissement, exclusion.
 * Pièces jointes : contenu généré par la seed, écrit en zone `files` et marqué disponible
 * (analyse antivirus non requise pour un contenu produit localement, voir rapport).
 */
import { createHash } from 'node:crypto';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { ChatMessageService } from 'src/chat/chat-message.service';
import { ChatModerationService } from 'src/chat/chat-moderation.service';
import { ChatReportService } from 'src/chat/chat-report.service';
import { makeImage, makePdf } from './seed-files';
import { teamOf } from './seed-applications';
import type { SeedContext, SeedEvent } from './seed-context';

const LINES = [
  'Bonjour à tous, hâte de vous retrouver !',
  'Est-ce qu’il y a un parking à proximité ?',
  'Je peux covoiturer depuis la gare, deux places libres.',
  'On se retrouve devant l’entrée principale ?',
  'Merci pour l’organisation, c’est très clair.',
  'Je risque d’arriver avec dix minutes de retard, désolé.',
  'Quelqu’un a une chasuble en plus ?',
  'Top, merci pour l’info !',
];

let clientSeq = 0;
const clientId = () => `seed-${String(++clientSeq).padStart(8, '0')}`;

async function members(ctx: SeedContext, e: SeedEvent) {
  const team = [...teamOf(ctx, e)];
  const volunteers = await ctx.prisma.task_assign.findMany({
    where: {
      task: { event_id: e.id },
      status: { in: ['active', 'change_pending', 'completed'] },
    },
    select: { user_id: true, task_id: true },
    distinct: ['user_id'],
  });
  return { team, volunteers };
}

/** Fichier déposé par un participant (non joint) : écrit en zone `files`, disponible. */
async function attachment(
  ctx: SeedContext,
  roomId: number,
  uploaderId: number,
  team: boolean,
  kind: 'pdf' | 'image',
  name: string,
) {
  const storage = ctx.get(FileStorageService);
  const key = storage.newKey();
  const data =
    kind === 'pdf'
      ? makePdf(name, [
          'Document de demonstration genere par la seed.',
          'Plan, horaires et contacts fictifs.',
        ])
      : await makeImage(ctx.rng, {
          width: 800,
          height: 600,
          label: name,
          format: 'jpeg',
        });
  await storage.write('files', key, data);
  const row = await ctx.prisma.chat_attachment.create({
    data: {
      room_id: roomId,
      uploader_id: uploaderId,
      uploader_team: team,
      storage_key: key,
      original_name: `${name}.${kind === 'pdf' ? 'pdf' : 'jpg'}`,
      extension: kind === 'pdf' ? 'pdf' : 'jpg',
      mime: kind === 'pdf' ? 'application/pdf' : 'image/jpeg',
      kind,
      size_bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
      width: kind === 'image' ? 800 : null,
      height: kind === 'image' ? 600 : null,
      status: 'available',
      scanned_at: ctx.now,
      available_at: ctx.now,
    },
    select: { id: true },
  });
  return row.id;
}

async function seedRoom(ctx: SeedContext, e: SeedEvent, rich: boolean) {
  const chat = ctx.get(ChatMessageService);
  const { team, volunteers } = await members(ctx, e);
  if (!volunteers.length) return null;
  const lead = e.principalId;
  const say = (
    userId: number,
    body: string,
    extra: Record<string, unknown> = {},
  ) =>
    ctx.attempt(`message ${e.key}`, () =>
      chat.send(e.roomId, ctx.auth(userId), {
        clientId: clientId(),
        body,
        ...extra,
      }),
    );

  const welcome = await ctx.attempt('annonce', () =>
    chat.announce(e.roomId, ctx.auth(lead), {
      clientId: clientId(),
      title: 'Infos pratiques',
      body: 'Rendez-vous 15 minutes avant votre créneau au point d’accueil. Pensez à une tenue confortable et à votre gourde.',
      requiresAck: true,
      mentions: { all: true },
    }),
  );
  const announcementId = welcome ? (welcome as { id: number }).id : null;
  if (announcementId)
    await ctx.attempt('épinglage', () =>
      chat.pin(announcementId, ctx.auth(lead)),
    );

  const ids: number[] = [];
  for (const [i, v] of volunteers.slice(0, rich ? 8 : 4).entries()) {
    const m = await say(v.user_id, ctx.rng.pick(LINES));
    if (m) ids.push((m as { id: number }).id);
    if (announcementId && i % 2 === 0)
      await ctx.attempt('accusé', () =>
        chat.ack(announcementId, ctx.auth(v.user_id)),
      );
  }
  // Réponse de l'équipe avec mention @personne, puis @mission
  const first = volunteers[0];
  if (ids[0])
    await say(
      team.find((t) => t !== lead) ?? lead,
      'Oui, le parking du gymnase est ouvert aux bénévoles.',
      { replyToId: ids[0], mentions: { users: [first.user_id] } },
    );
  await say(
    lead,
    'Équipe de cette mission : merci de passer récupérer vos chasubles à l’accueil.',
    { mentions: { tasks: [first.task_id] } },
  );
  if (volunteers[1])
    await say(
      volunteers[1].user_id,
      'Merci pour l’info, je préviens mon binôme.',
      { mentions: { users: [first.user_id] } },
    );
  for (const id of ids.slice(0, 3))
    for (const v of volunteers.slice(0, 3))
      await ctx.attempt('réaction', () =>
        chat.react(id, ctx.auth(v.user_id), {
          emoji: ctx.rng.pick(['👍', '❤️', '🎉', '✅']),
          active: true,
        }),
      );

  if (rich) {
    const pdf = await attachment(
      ctx,
      e.roomId,
      lead,
      true,
      'pdf',
      'Plan d’accès',
    );
    const photo = await attachment(
      ctx,
      e.roomId,
      lead,
      true,
      'image',
      'Repérage du site',
    );
    await say(lead, 'Voici le plan d’accès et une photo du site.', {
      attachmentIds: [pdf, photo],
    });
    const vPhoto = await attachment(
      ctx,
      e.roomId,
      volunteers[0].user_id,
      false,
      'image',
      'Ma chasuble',
    );
    await say(volunteers[0].user_id, '', { attachmentIds: [vPhoto] });
  }
  // Lectures : la moitié des bénévoles a tout lu, les autres ont des non-lus ; un salon en silencieux
  for (const [i, v] of volunteers.entries()) {
    if (i % 2 === 0)
      await ctx.attempt('lecture', () =>
        chat.markRead(e.roomId, ctx.auth(v.user_id)),
      );
    if (i === 3)
      await ctx.attempt('silencieux', () =>
        chat.setMuted(e.roomId, ctx.auth(v.user_id), true),
      );
  }
  return { ids, volunteers, team };
}

export async function seedChat(ctx: SeedContext) {
  const reports = ctx.get(ChatReportService);
  const moderation = ctx.get(ChatModerationService);
  const chat = ctx.get(ChatMessageService);
  const rich = [
    'festival',
    'course-jour',
    'maraude-exclusion',
    'concert-delegue',
  ];
  const others = ctx.events
    .filter(
      (e) =>
        ['upcoming', 'urgent', 'full', 'today'].includes(e.kind) &&
        !rich.includes(e.key),
    )
    .slice(0, 14);
  let rooms = 0;
  for (const key of rich)
    if (await seedRoom(ctx, ctx.event(key), true)) rooms++;
  for (const e of others) if (await seedRoom(ctx, e, false)) rooms++;
  ctx.note(
    'Communication',
    `${rooms} salons animés (annonce épinglée avec accusés, mentions, réactions, non-lus) ; pièces jointes sur ${rich.length} salons.`,
  );

  // Festival : signalement à l'équipe (ouvert) et signalement traité (retenu + retrait)
  const festival = ctx.event('festival');
  const fm = await members(ctx, festival);
  const spam = fm.volunteers[1]
    ? await ctx.attempt('message à signaler', () =>
        chat.send(festival.roomId, ctx.auth(fm.volunteers[1].user_id), {
          clientId: clientId(),
          body: 'Venez acheter mes bijoux artisanaux, lien en message privé !!!',
        }),
      )
    : null;
  if (spam && fm.volunteers[2]) {
    const r = await ctx.attempt('signalement équipe', () =>
      reports.create(ctx.auth(fm.volunteers[2].user_id), {
        roomId: festival.roomId,
        targetType: 'message',
        messageId: (spam as { id: number }).id,
        reason: 'spam',
        details: 'Publicité sans rapport avec l’événement.',
      }),
    );
    if (r) {
      const decided = await ctx.attempt('décision équipe', () =>
        reports.teamDecide(r.id, ctx.auth(festival.principalId), {
          decision: 'upheld',
          note: 'Publicité retirée, rappel des règles.',
          remove: true,
          warn: true,
        }),
      );
      if (decided)
        ctx.note(
          'Modération',
          `Festival : signalement ${r.id} retenu par l’équipe (message retiré, avertissement) — contestable par l’auteur (/moderation).`,
        );
    }
  }
  const rude = fm.volunteers[3]
    ? await ctx.attempt('message signalé ouvert', () =>
        chat.send(festival.roomId, ctx.auth(fm.volunteers[3].user_id), {
          clientId: clientId(),
          body: 'Franchement l’organisation est nulle cette année.',
        }),
      )
    : null;
  if (rude && fm.volunteers[0]) {
    const r = await ctx.attempt('signalement ouvert', () =>
      reports.create(ctx.auth(fm.volunteers[0].user_id), {
        roomId: festival.roomId,
        targetType: 'message',
        messageId: (rude as { id: number }).id,
        reason: 'inappropriate',
      }),
    );
    if (r)
      ctx.note(
        'Modération',
        `Festival : signalement ${r.id} OUVERT, à traiter par l’équipe (panneau Signalements).`,
      );
  }

  // Maraude : comportement signalé à l'administration, avertissement, puis exclusion d'Eva
  const maraude = ctx.event('maraude-exclusion');
  const mm = await members(ctx, maraude);
  const eva = ctx.user('eva.garnier');
  if (mm.volunteers.some((v) => v.user_id === eva.id)) {
    const insult = await ctx.attempt('message d’Eva', () =>
      chat.send(maraude.roomId, ctx.auth(eva.id), {
        clientId: clientId(),
        body: 'Vous êtes tous des incapables, je ne viendrai que si ça me chante.',
      }),
    );
    const reporter = mm.volunteers.find((v) => v.user_id !== eva.id);
    if (insult && reporter)
      await ctx.attempt('signalement admin', () =>
        reports.create(ctx.auth(reporter.user_id), {
          roomId: maraude.roomId,
          targetType: 'behavior',
          userId: eva.id,
          reason: 'harassment',
          details: 'Propos insultants répétés envers l’équipe.',
          toAdmin: true,
        }),
      );
    await ctx.attempt('avertissement', () =>
      moderation.warn(maraude.roomId, ctx.auth(maraude.principalId), {
        userId: eva.id,
        reason: 'Propos irrespectueux envers l’équipe.',
      }),
    );
    if (insult)
      await ctx.attempt('retrait du message', () =>
        moderation.removeMessage(
          (insult as { id: number }).id,
          ctx.auth(maraude.principalId),
          'Message insultant.',
        ),
      );
    const ex = await ctx.attempt('exclusion', () =>
      moderation.exclude(maraude.id, ctx.auth(maraude.principalId), {
        userId: eva.id,
        reason: 'Comportement irrespectueux répété.',
      }),
    );
    if (ex)
      ctx.note(
        'Modération',
        `eva.garnier EXCLUE de « ${maraude.name} » (affectation annulée) ; signalement admin ouvert ; nouvelle candidature → 403 EVENT_EXCLUDED.`,
      );
  }
}
