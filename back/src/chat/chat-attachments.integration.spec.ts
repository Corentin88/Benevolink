/**
 * Lot 7g — pièces jointes : droits et isolation, quotas sous concurrence, formats réels,
 * quarantaine et antivirus (faux clamd, verdicts EICAR simulés), indisponibilité et réessais,
 * téléchargement refusé, suppression, orphelins, justificatifs. Base benevolink_test.
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { mkdtempSync, promises as fs, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  task_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AntivirusService } from 'src/antivirus/antivirus.service';
import { previewToken } from './chat-preview';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { JustificationScanService } from 'src/antivirus/justification-scan.service';
import { assertScanned } from 'src/antivirus/scan-access';
import { fakeClamd } from 'src/antivirus/testing/fake-clamd';
import { PDF_OK, docx, png } from 'src/antivirus/testing/fixtures';
import { processImage } from 'src/antivirus/image-processing';
import { inspectFile } from 'src/antivirus/file-inspection';
import { ChatAccessService } from './chat-access.service';
import { ChatService } from './chat.service';
import { ChatMessageService } from './chat-message.service';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRealtimeService } from './chat-realtime.service';
import { ChatAttachmentService } from './chat-attachment.service';

jest.setTimeout(60_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.7g.${SUFFIX}@test.fr`;
const H = 3_600_000;
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('Échec attendu');
};
let seq = 0;
const cid = () => `t7g-${SUFFIX}-${++seq}`.slice(0, 36);
const file = (name: string, buffer: Buffer) => ({
  originalname: name,
  size: buffer.length,
  buffer,
});
const EICAR = Buffer.from(
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
);

type Name = 'owner' | 'v1' | 'v2' | 'other' | 'outsider';

describe('Chat — pièces jointes et antivirus (intégration)', () => {
  let prisma: PrismaService;
  let files: ChatAttachmentService;
  let messages: ChatMessageService;
  let storage: FileStorageService;
  let justifications: JustificationScanService;
  let orgA: number;
  let addressId: number;
  let clamd: Awaited<ReturnType<typeof fakeClamd>>;
  let verdict: (raw: Buffer) => string | null;
  const users: Record<Name, AuthUser> = {} as never;
  const storageDir = mkdtempSync(join(tmpdir(), 'benevolink-7g-'));

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.7g.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = (
      await prisma.event.findMany({
        where: { organization_id: { in: orgs.map((o) => o.id) } },
        select: { id: true },
      })
    ).map((e) => e.id);
    const taskWhere = { task: { event_id: { in: evts } } };
    await prisma.chat_member_state.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event.deleteMany({ where: { id: { in: evts } } });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: { id: { in: orgs.map((o) => o.address_id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  const makeEvent = async () => {
    const start = new Date(Date.now() - H);
    const end = new Date(Date.now() + 4 * H);
    const event = await prisma.event.create({
      data: {
        name: 'Fête 7g',
        description: 'Test 7g',
        address_id: addressId,
        organization_id: orgA,
        status: event_status.published,
        start,
        end,
        principal_organizer_id: users.owner.userId,
        chat_room: { create: {} },
      },
      include: { chat_room: true },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Accueil 7g',
        description: 'Mission',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 5,
        start,
        end,
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = await prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 5 },
    });
    for (const v of [users.v1, users.v2])
      await prisma.task_assign.create({
        data: {
          task_id: task.id,
          slot_id: slot.id,
          user_id: v.userId,
          active_slot_id: slot.id,
          status: assignment_status.active,
          slot_task: [],
        },
      });
    return { id: event.id, roomId: event.chat_room!.id };
  };

  const scanAll = async () => {
    await prisma.chat_attachment.updateMany({
      where: { status: 'quarantined' },
      data: { next_scan_at: null, scan_locked_until: null },
    });
    for (let i = 0; i < 10; i++) {
      const r = await files.processScans();
      if (r.clean + r.infected + r.retried + r.rejected === 0) break;
    }
  };

  beforeAll(async () => {
    process.env.FILE_STORAGE_DIR = storageDir;
    clamd = await fakeClamd((raw) => verdict(raw));
    verdict = () => 'stream: OK';
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(clamd.port);
    process.env.CLAMAV_TIMEOUT_MS = '2000';
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        ChatAccessService,
        ChatService,
        ChatPresenceService,
        ChatRealtimeService,
        ChatMessageService,
        ChatAttachmentService,
        AntivirusService,
        FileStorageService,
        JustificationScanService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    files = moduleRef.get(ChatAttachmentService);
    messages = moduleRef.get(ChatMessageService);
    storage = moduleRef.get(FileStorageService);
    justifications = moduleRef.get(JustificationScanService);
    await purge();
    for (const name of ['owner', 'v1', 'v2', 'other', 'outsider'] as const) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
          refreshToken: 'session',
          email_verified_at: new Date(),
          profil: {
            create: {
              first_name: name,
              last_name: 'Test',
              phone_number: '0600000000',
            },
          },
        },
      });
      users[name] = {
        userId: u.id,
        role: user_role.volunteer,
        emailVerified: true,
      };
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgA = (
      await prisma.organization.create({
        data: {
          name: `Asso 7g ${SUFFIX}`,
          description: 'Association de test 7g',
          user_id: users.owner.userId,
          address_id: addressId,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await purge();
    await clamd.close();
    await prisma.$disconnect();
    await fs.rm(storageDir, { recursive: true, force: true });
    delete process.env.CLAMAV_HOST;
    delete process.env.FILE_STORAGE_DIR;
  });

  afterEach(() => {
    verdict = () => 'stream: OK';
    for (const k of Object.keys(process.env))
      if (k.startsWith('CHAT_QUOTA_')) delete process.env[k];
  });

  it('quarantaine → analyse saine → disponible ; aucune lecture avant le verdict', async () => {
    const e = await makeEvent();
    const up = await files.upload(e.roomId, users.v1, file('photo.png', png()));
    expect(up.status).toBe('scanning');
    expect(codeOf(await fail(files.open(up.id, users.v1)))).toBe(
      'ATTACHMENT_SCANNING',
    );
    const row = await prisma.chat_attachment.findUniqueOrThrow({
      where: { id: up.id },
    });
    expect(row.storage_key).toMatch(/^[a-f0-9]{32}$/);
    expect(await storage.exists('quarantine', row.storage_key)).toBe(true);
    // Non joint : invisible des autres participants
    expect(codeOf(await fail(files.get(up.id, users.v2)))).toBe(
      'CHAT_ATTACHMENT_NOT_FOUND',
    );
    await scanAll();
    expect(await storage.exists('files', row.storage_key)).toBe(true);
    expect(await storage.exists('quarantine', row.storage_key)).toBe(false);
    const msg = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: '',
      attachmentIds: [up.id],
    });
    expect(msg.attachments).toHaveLength(1);
    expect(msg.attachments[0]).toMatchObject({
      status: 'available',
      previewable: true,
    });
    const opened = await files.open(up.id, users.v2);
    expect(opened.mime).toBe('image/png');
    // Isolation : autre salon, tiers, perte de droits
    expect(codeOf(await fail(files.open(up.id, users.outsider)))).toBe(
      'CHAT_ATTACHMENT_NOT_FOUND',
    );
    await prisma.task_assign.updateMany({
      where: { user_id: users.v2.userId, task: { event_id: e.id } },
      data: {
        status: 'cancelled',
        active_slot_id: null,
        cancelled_at: new Date(),
      },
    });
    expect(codeOf(await fail(files.open(up.id, users.v2)))).toBe(
      'CHAT_ATTACHMENT_NOT_FOUND',
    );
    expect(codeOf(await fail(files.list(e.roomId, users.v2, {})))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );
    expect(
      (await files.list(e.roomId, users.v1, { q: 'photo' })).items,
    ).toHaveLength(1);
  });

  it('EICAR détecté : supprimé, déposant informé, jamais disponible', async () => {
    const e = await makeEvent();
    verdict = (raw) =>
      raw.includes(Buffer.from('EICAR'))
        ? 'stream: Eicar-Test-Signature FOUND'
        : 'stream: OK';
    // L'équipe peut déposer du texte : la signature EICAR passe le contrôle de format
    const up = await files.upload(
      e.roomId,
      users.owner,
      file('eicar.txt', EICAR),
    );
    await scanAll();
    const row = await prisma.chat_attachment.findUniqueOrThrow({
      where: { id: up.id },
    });
    expect(row).toMatchObject({
      status: 'infected',
      reject_reason: 'INFECTED',
    });
    expect(await storage.exists('quarantine', row.storage_key)).toBe(false);
    expect(await storage.exists('files', row.storage_key)).toBe(false);
    const notes = await prisma.notification.findMany({
      where: { user_id: users.owner.userId, kind: 'attachment_rejected' },
    });
    expect(notes).toHaveLength(1);
    expect(codeOf(await fail(files.open(up.id, users.owner)))).toBe(
      'ATTACHMENT_UNAVAILABLE',
    );
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.owner, {
            clientId: cid(),
            body: 'x',
            attachmentIds: [up.id],
          }),
        ),
      ),
    ).toBe('CHAT_ATTACHMENT_INVALID');
  });

  it('antivirus indisponible : réessais, jamais sain, refus après 24 h ; chat textuel disponible', async () => {
    const e = await makeEvent();
    verdict = () => null; // coupure
    const up = await files.upload(e.roomId, users.v1, file('doc.pdf', PDF_OK));
    await files.processScans();
    let row = await prisma.chat_attachment.findUniqueOrThrow({
      where: { id: up.id },
    });
    expect(row).toMatchObject({ status: 'quarantined', scan_attempts: 1 });
    expect(row.next_scan_at!.getTime()).toBeGreaterThan(Date.now());
    verdict = () => 'garbage';
    await scanAll();
    row = await prisma.chat_attachment.findUniqueOrThrow({
      where: { id: up.id },
    });
    expect(row.status).toBe('quarantined');
    // Le texte reste envoyable pendant l'indisponibilité
    expect(
      (
        await messages.send(e.roomId, users.v1, {
          clientId: cid(),
          body: 'texte',
        })
      ).body,
    ).toBe('texte');
    await prisma.chat_attachment.update({
      where: { id: up.id },
      data: { created_at: new Date(Date.now() - 25 * H) },
    });
    await scanAll();
    row = await prisma.chat_attachment.findUniqueOrThrow({
      where: { id: up.id },
    });
    expect(row).toMatchObject({
      status: 'rejected',
      reject_reason: 'SCAN_UNAVAILABLE',
    });
    expect(await storage.exists('quarantine', row.storage_key)).toBe(false);
  });

  it('formats réels et rôles', async () => {
    const e = await makeEvent();
    expect(
      codeOf(
        await fail(files.upload(e.roomId, users.v1, file('cr.docx', docx()))),
      ),
    ).toBe('FORMAT_NOT_ALLOWED');
    expect(
      (await files.upload(e.roomId, users.owner, file('cr.docx', docx()))).kind,
    ).toBe('document');
    expect(
      codeOf(
        await fail(files.upload(e.roomId, users.v1, file('x.png', PDF_OK))),
      ),
    ).toBe('TYPE_MISMATCH');
    expect(
      codeOf(
        await fail(
          files.upload(
            e.roomId,
            users.owner,
            file('a.exe', Buffer.from('MZ\x90\0\x03')),
          ),
        ),
      ),
    ).toBe('UNSUPPORTED_TYPE');
    expect(
      codeOf(
        await fail(
          files.upload(
            e.roomId,
            users.v1,
            file(
              'big.png',
              Buffer.concat([png(), Buffer.alloc(2 * 1024 * 1024)]),
            ),
          ),
        ),
      ),
    ).toBe('FILE_TOO_LARGE');
  });

  it('quotas respectés sous téléversements concurrents (réservations comptées)', async () => {
    const e = await makeEvent();
    // Taille stockée (image réencodée par le serveur), base des quotas
    const one = (
      await processImage(inspectFile(png(), 'p.png', ['png']).buffer, 'png')
    ).buffer.length;
    process.env.CHAT_QUOTA_VOLUNTEER_EVENT = String(one * 3);
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        files.upload(e.roomId, users.v1, file('p.png', png())),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    const refused = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(codeOf(refused.reason)).toBe('QUOTA_USER_EVENT');
    // Équipe : quota distinct ; part réservée à l'équipe dans le volume total
    process.env.CHAT_QUOTA_EVENT_TOTAL = String(one * 5);
    process.env.CHAT_QUOTA_EVENT_TEAM_RESERVED = String(one * 2);
    process.env.CHAT_QUOTA_VOLUNTEER_EVENT = String(one * 10);
    expect(
      codeOf(
        await fail(files.upload(e.roomId, users.v2, file('p.png', png()))),
      ),
    ).toBe('QUOTA_EVENT');
    expect(
      (await files.upload(e.roomId, users.owner, file('p.png', png()))).status,
    ).toBe('scanning');
    // Nombre par message : 2 pour un bénévole
    const ids = (
      await prisma.chat_attachment.findMany({
        where: { room_id: e.roomId, uploader_id: users.v1.userId },
        select: { id: true },
      })
    ).map((r) => r.id);
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v1, {
            clientId: cid(),
            body: 'x',
            attachmentIds: ids,
          }),
        ),
      ),
    ).toBe('CHAT_TOO_MANY_ATTACHMENTS');
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v2, {
            clientId: cid(),
            body: 'x',
            attachmentIds: [ids[0]],
          }),
        ),
      ),
    ).toBe('CHAT_ATTACHMENT_INVALID');
  });

  it('suppression : par le déposant seulement ; message supprimé = fichiers inaccessibles', async () => {
    const e = await makeEvent();
    const a = await files.upload(e.roomId, users.v1, file('a.pdf', PDF_OK));
    const b = await files.upload(e.roomId, users.v1, file('b.pdf', PDF_OK));
    await scanAll();
    const m = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'docs',
      attachmentIds: [a.id, b.id],
    });
    expect(codeOf(await fail(files.remove(a.id, users.v2)))).toBe(
      'CHAT_ATTACHMENT_FORBIDDEN',
    );
    await files.remove(a.id, users.v1);
    expect(codeOf(await fail(files.open(a.id, users.v2)))).toBe(
      'CHAT_ATTACHMENT_NOT_FOUND',
    );
    expect(
      (await messages.byIds(e.roomId, users.v2, [m.id])).items[0].attachments,
    ).toHaveLength(1);
    const keyB = (
      await prisma.chat_attachment.findUniqueOrThrow({ where: { id: b.id } })
    ).storage_key;
    await messages.remove(m.id, users.v1);
    expect(codeOf(await fail(files.open(b.id, users.v2)))).toBe(
      'CHAT_ATTACHMENT_NOT_FOUND',
    );
    expect(await storage.exists('files', keyB)).toBe(false);
  });

  it('balayage : réservations interrompues, abandons 24 h, orphelins disque', async () => {
    const e = await makeEvent();
    const up = await files.upload(e.roomId, users.v1, file('old.png', png()));
    await prisma.chat_attachment.update({
      where: { id: up.id },
      data: { created_at: new Date(Date.now() - 25 * H) },
    });
    const stuck = await prisma.chat_attachment.create({
      data: {
        room_id: e.roomId,
        uploader_id: users.v1.userId,
        uploader_team: false,
        storage_key: storage.newKey(),
        original_name: 'x.png',
        extension: 'png',
        mime: 'image/png',
        kind: 'image',
        size_bytes: 10,
        status: 'reserved',
        created_at: new Date(Date.now() - 2 * H),
      },
    });
    const orphan = storage.newKey();
    await storage.write('files', orphan, Buffer.from('orphelin'));
    const old = (Date.now() - 2 * H) / 1000;
    utimesSync(storage.path('files', orphan), old, old);
    const result = await files.sweep();
    expect(result.abandoned).toBeGreaterThanOrEqual(1);
    expect(result.reservations).toBeGreaterThanOrEqual(1);
    expect(await storage.exists('files', orphan)).toBe(false);
    expect(
      (await prisma.chat_attachment.findUniqueOrThrow({ where: { id: up.id } }))
        .status,
    ).toBe('expired');
    expect(
      (
        await prisma.chat_attachment.findUniqueOrThrow({
          where: { id: stuck.id },
        })
      ).status,
    ).toBe('expired');
    expect(() => storage.path('files', '../../etc/passwd')).toThrow();
  });

  it('aperçu PDF par jeton : chaque lecture revérifie compte, droits, contenu et échéance du salon', async () => {
    process.env.SECRET_KEY = process.env.SECRET_KEY ?? 'test-secret';
    const e = await makeEvent();
    const pdfIn = async () => {
      const key = storage.newKey();
      await storage.write('files', key, PDF_OK);
      const m = await prisma.chat_message.create({
        data: {
          room_id: e.roomId,
          author_id: users.owner.userId,
          author_role: 'principal',
          body: 'Plan',
          attachment_count: 1,
        },
      });
      const a = await prisma.chat_attachment.create({
        data: {
          room_id: e.roomId,
          message_id: m.id,
          uploader_id: users.owner.userId,
          uploader_team: true,
          storage_key: key,
          original_name: 'plan.pdf',
          extension: 'pdf',
          mime: 'application/pdf',
          kind: 'pdf',
          size_bytes: PDF_OK.length,
          status: 'available',
        },
      });
      return { attachmentId: a.id, messageId: m.id };
    };
    const ok = async (id: number, user: AuthUser) => {
      const f = await files.openPreview(
        id,
        previewToken(id, user.userId).token,
      );
      f.stream.destroy();
      return true;
    };
    const denied = async (id: number, token: string) =>
      codeOf(await fail(files.openPreview(id, token)));

    const a = await pdfIn();
    const t1 = previewToken(a.attachmentId, users.v1.userId).token;
    const t2 = previewToken(a.attachmentId, users.v2.userId).token;
    expect(await ok(a.attachmentId, users.v1)).toBe(true);
    // Jeton d'un autre fichier, falsifié, ou d'un tiers sans droit sur le salon
    expect(await denied(a.attachmentId + 1, t1)).toBe('PREVIEW_EXPIRED');
    expect(await denied(a.attachmentId, t1.replace(/.$/, 'x'))).toBe(
      'PREVIEW_EXPIRED',
    );
    expect(
      await denied(
        a.attachmentId,
        previewToken(a.attachmentId, users.outsider.userId).token,
      ),
    ).toBe('PREVIEW_EXPIRED');
    // Perte d'affectation (même jeton encore valide) : refus immédiat
    await prisma.task_assign.updateMany({
      where: { user_id: users.v1.userId, task: { event_id: e.id } },
      data: {
        status: assignment_status.cancelled,
        active_slot_id: null,
        cancelled_at: new Date(),
      },
    });
    expect(await denied(a.attachmentId, t1)).toBe('PREVIEW_EXPIRED');
    // Suspension (même jeton) : refus immédiat
    await prisma.user.update({
      where: { id: users.v2.userId },
      data: { suspended_at: new Date() },
    });
    expect(await denied(a.attachmentId, t2)).toBe('PREVIEW_EXPIRED');
    await prisma.user.update({
      where: { id: users.v2.userId },
      data: { suspended_at: null },
    });
    // Contenu retiré par la modération : refus
    const b = await pdfIn();
    const tb = previewToken(b.attachmentId, users.v2.userId).token;
    await prisma.chat_message.update({
      where: { id: b.messageId },
      data: { removed_at: new Date(), body: null },
    });
    expect(await denied(b.attachmentId, tb)).toBe('PREVIEW_EXPIRED');
    // Salon expiré (clos depuis 8 jours) : refus même pour l'organisateur principal
    const c = await pdfIn();
    const to = previewToken(c.attachmentId, users.owner.userId).token;
    expect(await ok(c.attachmentId, users.owner)).toBe(true);
    const past = new Date(Date.now() - 8 * 24 * H);
    await prisma.event.update({
      where: { id: e.id },
      data: { status: event_status.end, end: past, closed_at: past },
    });
    await prisma.task_slot.updateMany({
      where: { task: { event_id: e.id } },
      data: { start: new Date(past.getTime() - H), end: past },
    });
    expect(await denied(c.attachmentId, to)).toBe('PREVIEW_EXPIRED');
  });

  it('justificatifs : quarantaine, verdict sain ou suppression, anciens dépôts inchangés', async () => {
    const e = await makeEvent();
    const assignments = await prisma.task_assign.findMany({
      where: { task: { event_id: e.id } },
      select: { id: true, user_id: true, slot_id: true },
    });
    const withdrawal = (a: (typeof assignments)[number]) =>
      prisma.assignment_withdrawal.create({
        data: {
          assignment_id: a.id,
          user_id: a.user_id,
          slot_id: a.slot_id!,
          hours_before: 1,
          late: true,
          status: 'pending_review',
        },
      });
    const [w1, w2] = [
      await withdrawal(assignments[0]),
      await withdrawal(assignments[1]),
    ];
    const pending = await prisma.withdrawal_attachment.create({
      data: {
        withdrawal_id: w1.id,
        file_name: 'j.pdf',
        mime_type: 'application/pdf',
        size: PDF_OK.length,
        sha256: '0'.repeat(64),
        data: new Uint8Array(PDF_OK),
        purge_after: new Date(Date.now() + 30 * 24 * H),
      },
    });
    const infected = await prisma.withdrawal_attachment.create({
      data: {
        withdrawal_id: w2.id,
        file_name: 'e.pdf',
        mime_type: 'application/pdf',
        size: EICAR.length,
        sha256: '0'.repeat(64),
        data: new Uint8Array(EICAR),
        purge_after: new Date(Date.now() + 30 * 24 * H),
      },
    });
    try {
      expect(() => assertScanned('pending')).toThrow('Analyse antivirus');
      expect(() => assertScanned('legacy')).not.toThrow();
      verdict = (raw) =>
        raw.includes(Buffer.from('EICAR'))
          ? 'stream: Eicar-Test-Signature FOUND'
          : 'stream: OK';
      await justifications.processDue();
      const a = await prisma.withdrawal_attachment.findUniqueOrThrow({
        where: { id: pending.id },
      });
      const b = await prisma.withdrawal_attachment.findUniqueOrThrow({
        where: { id: infected.id },
      });
      expect(a.scan_status).toBe('clean');
      expect(b.scan_status).toBe('infected');
      expect(b.data).toBeNull();
    } finally {
      await prisma.withdrawal_attachment.deleteMany({
        where: { id: { in: [pending.id, infected.id] } },
      });
    }
  });
});
