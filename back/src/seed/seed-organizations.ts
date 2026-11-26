/**
 * Associations fictives : propriétaires, gestionnaires, domaines, invitations et transfert en
 * attente. Vérification, archivage et suspension passent par `ClubService` (notifications et
 * effets réels) ; la suspension est appliquée en fin de seed (`finalizeOrganizations`).
 */
import { ClubService } from 'src/club/club.service';
import { CITIES } from './seed-data';
import { ORGS } from './seed-data-orgs';
import { SEED_DOMAIN, type SeedContext } from './seed-context';

export async function seedOrganizations(ctx: SeedContext) {
  const { prisma, rng } = ctx;
  for (const spec of ORGS) {
    const city = CITIES[spec.city];
    const owner = ctx.user(spec.owner);
    const created = new Date(ctx.now.getTime() - ctx.days(rng.int(200, 380)));
    const org = await prisma.organization.create({
      data: {
        name: spec.name,
        description: spec.description,
        user: { connect: { id: owner.id } },
        created_at: created,
        address: {
          create: {
            num: String(rng.int(1, 60)),
            street: rng.pick(city.streets),
            city: city.city,
            postal_code: city.postal,
            country: 'France',
            latitude: city.lat + (rng.next() - 0.5) * 0.01,
            longitude: city.lng + (rng.next() - 0.5) * 0.01,
          },
        },
        domain_organization: {
          create: spec.domains.map((domain_name) => ({ domain_name })),
        },
        organization_manager: {
          create: spec.managers.map((key) => ({
            user_id: ctx.user(key).id,
            created_at: new Date(created.getTime() + ctx.days(10)),
          })),
        },
      },
      select: { id: true },
    });
    ctx.orgs.set(spec.key, {
      id: org.id,
      key: spec.key,
      name: spec.name,
      city: city.city,
      ownerId: owner.id,
      managerIds: spec.managers.map((k) => ctx.user(k).id),
      state: spec.state,
    });
  }

  // Vérification par l'administration (service réel : notification de l'équipe)
  const clubs = ctx.get(ClubService);
  for (const spec of ORGS.filter((o) => o.state === 'verified'))
    await clubs.setVerification(ctx.org(spec.key).id, true);

  // Invitations en attente : un compte existant (à accepter dans l'appli) et une adresse externe
  const entraide = ctx.org('entraide');
  await prisma.organization_invitation.createMany({
    data: [
      {
        organization_id: entraide.id,
        mail: ctx.user('zoe.guerin').mail,
        invited_by_id: entraide.ownerId,
        expires_at: new Date(ctx.now.getTime() + ctx.days(6)),
        created_at: new Date(ctx.now.getTime() - ctx.days(1)),
      },
      {
        organization_id: ctx.org('festival').id,
        mail: `nouveau.gestionnaire@${SEED_DOMAIN}`,
        invited_by_id: ctx.org('festival').ownerId,
        expires_at: new Date(ctx.now.getTime() + ctx.days(5)),
        created_at: new Date(ctx.now.getTime() - ctx.days(2)),
      },
      {
        organization_id: ctx.org('courir').id,
        mail: ctx.user('chloe.bertrand').mail,
        invited_by_id: ctx.org('courir').ownerId,
        expires_at: new Date(ctx.now.getTime() - ctx.days(20)),
        created_at: new Date(ctx.now.getTime() - ctx.days(27)),
        accepted_at: new Date(ctx.now.getTime() - ctx.days(26)),
      },
    ],
  });
  ctx.note(
    'Associations',
    `Invitation en attente : zoe.guerin → « ${entraide.name} » (à accepter depuis son compte).`,
  );

  // Transfert de propriété en attente : Lien Seniors → sa gestionnaire
  const seniors = ctx.org('seniors');
  await prisma.organization_ownership_transfer.create({
    data: {
      organization_id: seniors.id,
      from_user_id: seniors.ownerId,
      to_user_id: ctx.user('lea.lefebvre').id,
      created_at: new Date(ctx.now.getTime() - ctx.days(1)),
    },
  });
  ctx.note(
    'Associations',
    `Transfert de propriété en attente : « ${seniors.name} » (pierre.moreau → lea.lefebvre).`,
  );
}

/** Archivage (propriétaire) et suspension (administration), après la création des événements. */
export async function finalizeOrganizations(ctx: SeedContext) {
  const clubs = ctx.get(ClubService);
  const theatre = ctx.org('theatre');
  await ctx.attempt('archivage', () =>
    clubs.archive(theatre.id, ctx.auth(theatre.ownerId)),
  );
  const banque = ctx.org('banque');
  await clubs.suspend(
    banque.id,
    'Recette : documents statutaires à fournir à l’administration.',
  );
  ctx.note(
    'Associations',
    `« ${theatre.name} » archivée (réactivable par julien.bernard) ; « ${banque.name} » suspendue (levée par un admin).`,
  );
}
