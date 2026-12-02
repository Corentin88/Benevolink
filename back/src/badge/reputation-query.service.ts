import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { organization_status } from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { KarmaService } from 'src/karma/karma.service';
import { KARMA_SCALE } from 'src/karma/karma-rules';
import { reviewSummaries } from 'src/review/review-summaries';
import { displayName } from 'src/user/display-name';
import { criterionValue } from './badge-rules';

import {
  DEFINITION_SELECT,
  categoryLabels,
  presentDefinition,
  tracks,
} from './badge-presentation';
import { factCounts, type Owner } from './badge.service';

type Tx = Prisma.TransactionClient;

/**
 * Vues de consultation des badges et de la réputation (lots 6b-6d) : catalogue, badges et
 * progression du bénévole, badges et réputation publique d'une association, profil d'un
 * bénévole pour l'équipe d'un événement. Lecture seule : le moteur (attributions, faits,
 * synchronisations) reste dans BadgeService.
 */
@Injectable()
export class ReputationQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
  ) {}

  /** Catalogue actif (aucune donnée personnelle). */
  async catalog() {
    const rows = await this.prisma.badge_definition.findMany({
      where: { status: 'active' },
      orderBy: [
        { beneficiary: 'asc' },
        { family: 'asc' },
        { ref_key: 'asc' },
        { threshold: 'asc' },
      ],
      select: { ...DEFINITION_SELECT, beneficiary: true },
    });
    const labels = await categoryLabels(this.prisma);
    return rows.map((d) => ({
      ...presentDefinition(d, labels),
      beneficiary: d.beneficiary,
    }));
  }

  /** Badges obtenus (en vigueur), badges archivés compris : acquis. */
  private async earned(owner: Owner) {
    const labels = await categoryLabels(this.prisma);
    const rows = await this.prisma.badge_award.findMany({
      where: { owner_type: owner.type, owner_id: owner.id, active: true },
      orderBy: { awarded_at: 'desc' },
      select: {
        first_awarded_at: true,
        awarded_at: true,
        definition: { select: DEFINITION_SELECT },
      },
    });
    return rows.map((r) => ({
      ...presentDefinition(r.definition, labels),
      archived: r.definition.status === 'archived',
      firstAwardedAt: r.first_awarded_at,
      awardedAt: r.awarded_at,
    }));
  }

  /**
   * Progression : une piste par (famille, critère, référence), définitions actives triées par
   * seuil ; meilleur palier obtenu et prochain palier avec ce qui reste à faire.
   */
  private async progress(owner: Owner) {
    const [definitions, awards, counts, labels] = await Promise.all([
      this.prisma.badge_definition.findMany({
        where: { beneficiary: owner.type, status: 'active' },
        orderBy: [{ family: 'asc' }, { ref_key: 'asc' }, { threshold: 'asc' }],
        select: DEFINITION_SELECT,
      }),
      this.prisma.badge_award.findMany({
        where: { owner_type: owner.type, owner_id: owner.id, active: true },
        select: { definition_id: true },
      }),
      factCounts(this.prisma as unknown as Tx, owner),
      categoryLabels(this.prisma),
    ]);
    return tracks(
      definitions,
      new Set(awards.map((a) => a.definition_id)),
      counts,
      labels,
    );
  }

  async mine(user: AuthUser) {
    const owner: Owner = { type: 'volunteer', id: user.userId };
    const [earned, progress] = await Promise.all([
      this.earned(owner),
      this.progress(owner),
    ]);
    return { earned, progress };
  }

  /**
   * Badges d'une association : visibles comme sa fiche publique (active, ou équipe / admin) ;
   * progression réservée à son équipe et aux admins. Indépendants des membres (un transfert de
   * propriété ne les modifie pas).
   */
  async organizationBadges(organizationId: number, user: AuthUser) {
    const manager = await this.assertOrganizationVisible(organizationId, user);
    const owner: Owner = { type: 'organization', id: organizationId };
    return {
      organizationId,
      earned: await this.earned(owner),
      progress: manager ? await this.progress(owner) : null,
    };
  }

  /**
   * Visibilité d'une association comme sa fiche publique : active pour tous, sinon équipe et
   * admins seulement (404 sinon, aucune fuite d'existence). Renvoie « peut gérer ».
   */
  private async assertOrganizationVisible(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: ResourceAccessService.organizationAccessSelect(user),
    });
    const manager =
      !!organization && this.resourceAccess.canManage(organization, user);
    if (
      !organization ||
      (organization.status !== organization_status.active && !manager)
    )
      throw new NotFoundException('Association introuvable');
    return manager;
  }

  /**
   * Réputation publique d'une association (lot 6d.2), en une requête : karma (solde seul,
   * jamais l'historique), compteurs des faits validés (événements réalisés, bénévoles
   * distincts : mêmes faits que les badges), badges obtenus, agrégats des avis publiés.
   * Aucune progression, aucun signalement, aucune identité. Visible comme la fiche.
   */
  async organizationReputation(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    await this.assertOrganizationVisible(organizationId, user);
    const owner: Owner = { type: 'organization', id: organizationId };
    const [account, counts, earned, summaries] = await Promise.all([
      this.prisma.karma_account.findUnique({
        where: { organization_id: organizationId },
        select: { balance: true },
      }),
      factCounts(this.prisma as unknown as Tx, owner),
      this.earned(owner),
      reviewSummaries(this.prisma, 'organization_review', [organizationId]),
    ]);
    return {
      organizationId,
      karma: {
        balance: account?.balance ?? KARMA_SCALE.initial,
        scale: {
          initial: KARMA_SCALE.initial,
          min: KARMA_SCALE.min,
          max: KARMA_SCALE.max,
        },
      },
      stats: {
        realizedEvents: criterionValue('realized_events', '', counts),
        distinctVolunteers: criterionValue('distinct_volunteers', '', counts),
      },
      badges: earned.map(({ firstAwardedAt: _f, ...b }) => b),
      reviews: summaries.get(organizationId)!,
    };
  }

  /**
   * Contexte d'événement : équipe de l'événement ET bénévole candidat ou affecté à CET événement,
   * compte non supprimé ; 404 sinon (aucun annuaire, aucune fuite d'existence).
   */
  private async assertVolunteerInEvent(
    eventId: number,
    volunteerId: number,
    user: AuthUser,
  ) {
    await this.resourceAccess.assertCanManageEvent(
      eventId,
      user,
      'applications',
    );
    const [application, assignment, account] = await Promise.all([
      this.prisma.user_apply_task.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { user_id: true },
      }),
      this.prisma.task_assign.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { id: true },
      }),
      this.prisma.user.findUnique({
        where: { id: volunteerId },
        select: { deleted_at: true },
      }),
    ]);
    if ((!application && !assignment) || !account || account.deleted_at)
      throw new NotFoundException('Bénévole introuvable pour cet événement');
  }

  /**
   * Profil d'un bénévole pour l'équipe d'un événement où il est candidat ou affecté (lot 6d.3) :
   * nom, photo, présentation, compétences, domaines, karma (nombre seul), statistiques de
   * participations validées, badges obtenus, agrégat des avis publiés. Jamais de coordonnées,
   * d'historique de karma, de motif, de justificatif, de progression ni de signalement.
   */
  async volunteerProfileInEvent(
    eventId: number,
    volunteerId: number,
    user: AuthUser,
  ) {
    await this.assertVolunteerInEvent(eventId, volunteerId, user);
    const owner: Owner = { type: 'volunteer', id: volunteerId };
    const [account, counts, earned, summaries, scores] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: volunteerId },
        select: {
          id: true,
          deleted_at: true,
          profil: {
            select: {
              first_name: true,
              last_name: true,
              description: true,
              profil_picture: true,
            },
          },
          user_skill: {
            orderBy: { skill_name: 'asc' },
            select: { skill_name: true },
          },
          user_domain: {
            orderBy: { domain_name: 'asc' },
            select: { domain_name: true },
          },
        },
      }),
      factCounts(this.prisma as unknown as Tx, owner),
      this.earned(owner),
      reviewSummaries(this.prisma, 'volunteer_review', [volunteerId]),
      this.karma.scoresOf([{ id: volunteerId, deleted_at: null }]),
    ]);
    const profil = account.profil[0];
    return {
      eventId,
      volunteer: {
        id: account.id,
        name: displayName(account),
        description: profil?.description ?? null,
        picture: profil?.profil_picture ?? null,
        skills: account.user_skill.map((s) => s.skill_name),
        domains: account.user_domain.map((d) => d.domain_name),
      },
      karma: {
        balance: scores.get(volunteerId) ?? KARMA_SCALE.initial,
        scale: {
          initial: KARMA_SCALE.initial,
          min: KARMA_SCALE.min,
          max: KARMA_SCALE.max,
        },
      },
      stats: {
        realizedEvents: criterionValue('events', '', counts),
        lateReplacements: criterionValue('late_replacements', '', counts),
        distinctCategories: criterionValue('distinct_categories', '', counts),
        distinctDomains: criterionValue('distinct_domains', '', counts),
        distinctOrganizations: criterionValue(
          'distinct_organizations',
          '',
          counts,
        ),
      },
      badges: earned.map(({ firstAwardedAt: _f, ...b }) => b),
      reviews: summaries.get(volunteerId)!,
    };
  }

  /**
   * Badges obtenus d'un bénévole, pour l'équipe d'un événement auquel il a candidaté ou été
   * affecté (contexte de candidature ou de mission). Jamais la progression, l'historique, les
   * faits ni les justificatifs ; aucun annuaire : 404 hors de ce contexte.
   */
  async volunteerInEvent(eventId: number, volunteerId: number, user: AuthUser) {
    await this.assertVolunteerInEvent(eventId, volunteerId, user);
    return {
      volunteerId,
      earned: (await this.earned({ type: 'volunteer', id: volunteerId })).map(
        ({ firstAwardedAt: _f, ...b }) => b,
      ),
    };
  }
}
