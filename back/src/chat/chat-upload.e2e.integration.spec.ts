/**
 * Lot 7j — téléversement RÉEL de bout en bout : backend HTTP réel (conteneur temporaire),
 * volume privé, ClamAV réel, base benevolink_test. Exécuté seulement si `E2E_API_URL` est défini
 * (script 55 de vérification) ; ignoré dans la campagne ordinaire.
 * Vérifie : quarantaine puis mise à disposition après analyse, réencodage serveur (≤ 2560 px,
 * aucune métadonnée), EICAR refusé, aperçu PDF par jeton sur l'origine de l'API, révocation
 * après exclusion, charge raisonnable (téléversements concurrents d'images).
 */
import { JwtService } from '@nestjs/jwt';
import sharp from 'sharp';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  task_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import { H } from 'src/testing/helpers';
import { credentialVersion } from 'src/auth/session.service';

const API = process.env.E2E_API_URL;
const run = API ? describe : describe.skip;
jest.setTimeout(240_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.e2e7j.${SUFFIX}@test.fr`;
const EICAR =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

run('Chat — téléversement réel (backend, volume, ClamAV)', () => {
  const prisma = new PrismaService();
  const jwt = new JwtService({ secret: process.env.SECRET_KEY });
  const tokens: Record<string, string> = {};
  const ids: Record<string, number> = {};
  let roomId = 0;
  let eventId = 0;
  let orgId = 0;
  let addressId = 0;
  const timings: Record<string, number> = {};

  const http = async (
    user: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${tokens[user]}`,
        ...(body && !(body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
    return res;
  };

  const upload = async (
    user: string,
    name: string,
    data: Buffer,
    type: string,
  ) => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)], { type }), name);
    const res = await http(
      user,
      'POST',
      `/chat/rooms/${roomId}/attachments`,
      form,
    );
    const json = (await res.json()) as {
      id: number;
      status: string;
      code?: string;
    };
    if (res.status !== 201)
      throw new Error(`upload ${res.status} ${JSON.stringify(json)}`);
    return json;
  };

  const waitFor = async (user: string, id: number, timeoutMs = 120_000) => {
    const start = Date.now();
    for (;;) {
      const res = await http(user, 'GET', `/chat/attachments/${id}`);
      const json = (await res.json()) as { status: string };
      if (json.status !== 'scanning') return json.status;
      if (Date.now() - start > timeoutMs)
        throw new Error('analyse trop longue');
      await sleep(250);
    }
  };

  beforeAll(async () => {
    for (const name of ['owner', 'v1']) {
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
              last_name: 'E2E',
              phone_number: '0600000000',
            },
          },
        },
      });
      ids[name] = u.id;
      tokens[name] = await jwt.signAsync(
        {
          userId: u.id,
          role: user_role.volunteer,
          sv: credentialVersion(u.password),
        },
        { expiresIn: '1h', algorithm: 'HS256' },
      );
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso E2E ${SUFFIX}`,
          description: 'E2E 7j',
          user_id: ids.owner,
          address_id: addressId,
        },
      })
    ).id;
    const start = new Date(Date.now() - H);
    const end = new Date(Date.now() + 5 * H);
    const event = await prisma.event.create({
      data: {
        name: 'E2E 7j',
        description: 'E2E',
        address_id: addressId,
        organization_id: orgId,
        status: event_status.in_progress,
        start,
        end,
        principal_organizer_id: ids.owner,
        chat_room: { create: {} },
      },
      include: { chat_room: true },
    });
    eventId = event.id;
    roomId = event.chat_room!.id;
    const task = await prisma.task.create({
      data: {
        name: 'Mission E2E',
        description: 'E2E',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 3,
        start,
        end,
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = await prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 3 },
    });
    await prisma.task_assign.create({
      data: {
        task_id: task.id,
        slot_id: slot.id,
        active_slot_id: slot.id,
        user_id: ids.v1,
        status: assignment_status.active,
        slot_task: [],
      },
    });
  });

  afterAll(async () => {
    console.log('MESURES E2E 7j', JSON.stringify(timings));
    const evts = [eventId];
    await prisma.chat_evidence.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.chat_moderation.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.notification.deleteMany({
      where: { user_id: { in: Object.values(ids) } },
    });
    await prisma.chat_attachment.deleteMany({ where: { room_id: roomId } });
    await prisma.chat_message.deleteMany({ where: { room_id: roomId } });
    await prisma.task_assign.deleteMany({
      where: { task: { event_id: eventId } },
    });
    await prisma.task_slot.deleteMany({
      where: { task: { event_id: eventId } },
    });
    await prisma.task.deleteMany({ where: { event_id: eventId } });
    await prisma.event.deleteMany({ where: { id: eventId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.address.deleteMany({ where: { id: addressId } });
    await prisma.profil.deleteMany({
      where: { user_id: { in: Object.values(ids) } },
    });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.$disconnect();
  });

  it('image : quarantaine, analyse réelle, réencodage 2560 px sans métadonnées', async () => {
    const photo = await sharp({
      create: { width: 4000, height: 3000, channels: 3, background: '#3a7' },
    })
      .withMetadata({ orientation: 1 })
      .withExifMerge({
        IFD0: { Make: 'Appareil', Model: 'Secret' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 0/1' },
      })
      .jpeg({ quality: 70 })
      .toBuffer();
    const t0 = Date.now();
    const up = await upload('v1', 'photo.jpg', photo, 'image/jpeg');
    timings.uploadImageMs = Date.now() - t0;
    expect(up.status).toBe('scanning');
    expect(await waitFor('v1', up.id)).toBe('available');
    timings.imageAvailableMs = Date.now() - t0;
    const res = await http('v1', 'GET', `/chat/attachments/${up.id}/content`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const stored = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(stored).metadata();
    expect([meta.width, meta.height]).toEqual([2560, 1920]);
    expect(meta.exif).toBeUndefined();
    expect(stored.includes(Buffer.from('Secret'))).toBe(false);
  });

  it('EICAR réel : jamais disponible, déposant informé', async () => {
    const up = await upload(
      'owner',
      'note.txt',
      Buffer.from(EICAR),
      'text/plain',
    );
    expect(await waitFor('owner', up.id)).toBe('rejected');
    const res = await http(
      'owner',
      'GET',
      `/chat/attachments/${up.id}/content`,
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    const n = await prisma.notification.count({
      where: { user_id: ids.owner, kind: 'attachment_rejected' },
    });
    expect(n).toBe(1);
  });

  it('aperçu PDF : jeton court sur l’origine de l’API, intégration limitée au front', async () => {
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n',
    );
    const up = await upload('v1', 'plan.pdf', pdf, 'application/pdf');
    expect(await waitFor('v1', up.id)).toBe('available');
    const res = await http('v1', 'POST', `/chat/attachments/${up.id}/preview`);
    expect(res.status).toBe(200);
    const { url } = (await res.json()) as { url: string };
    expect(url.startsWith(API!)).toBe(true);
    const view = await fetch(url);
    expect(view.status).toBe(200);
    expect(view.headers.get('content-security-policy')).toContain(
      'frame-ancestors',
    );
    expect(view.headers.get('content-type')).toBe('application/pdf');
    expect((await fetch(url.replace(/token=[^&]+/, 'token=faux'))).status).toBe(
      404,
    );
    // Un tiers sans droit sur le salon n'obtient aucun jeton
    const outsider = await jwt.signAsync(
      { userId: 999999999, role: user_role.volunteer },
      { expiresIn: '1h', algorithm: 'HS256' },
    );
    const denied = await fetch(`${API}/chat/attachments/${up.id}/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${outsider}` },
    });
    expect(denied.status).toBe(401);
  });

  it('charge raisonnable : 12 images concurrentes analysées et réencodées', async () => {
    const images = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        sharp({
          create: {
            width: 3200,
            height: 2400,
            channels: 3,
            background: { r: 20 * i, g: 120, b: 200 - 10 * i },
          },
        })
          .jpeg({ quality: 80 })
          .toBuffer(),
      ),
    );
    const t0 = Date.now();
    const ups = await Promise.all(
      images.map((img, i) =>
        upload('owner', `lot-${i}.jpg`, img, 'image/jpeg'),
      ),
    );
    timings.loadUploads12Ms = Date.now() - t0;
    const statuses = await Promise.all(ups.map((u) => waitFor('owner', u.id)));
    timings.loadAvailable12Ms = Date.now() - t0;
    expect(statuses.every((s) => s === 'available')).toBe(true);
  });

  it('exclusion : fichiers immédiatement inaccessibles à l’exclu', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    const up = await upload('owner', 'consignes.pdf', pdf, 'application/pdf');
    expect(await waitFor('owner', up.id)).toBe('available');
    const msg = await http('owner', 'POST', `/chat/rooms/${roomId}/messages`, {
      clientId: `e2e-${SUFFIX}`,
      body: 'Consignes',
      attachmentIds: [up.id],
    });
    expect(msg.status).toBe(201);
    expect(
      (await http('v1', 'GET', `/chat/attachments/${up.id}/content`)).status,
    ).toBe(200);
    const ex = await http('owner', 'POST', `/event/${eventId}/exclusions`, {
      userId: ids.v1,
      reason: 'Test de révocation',
    });
    expect(ex.status).toBe(201);
    expect(
      (await http('v1', 'GET', `/chat/attachments/${up.id}/content`)).status,
    ).toBe(404);
    expect((await http('v1', 'GET', `/chat/rooms/${roomId}`)).status).toBe(404);
  });
});
