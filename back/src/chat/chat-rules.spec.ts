import { assignment_status, event_status } from 'prisma/generated/prisma/enums';
import {
  ChatAccessInput,
  assignmentGrantsAccess,
  chatTimeline,
  resolveChatAccess,
} from './chat-rules';
import { H } from 'src/testing/helpers';

const NOW = new Date('2026-11-19T12:00:00Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * H);

const timeline = (
  status: event_status,
  o: Partial<{
    end: Date;
    closedAt: Date;
    cancelledAt: Date;
    lastSlotEnd: Date;
  }> = {},
) =>
  chatTimeline(
    {
      status,
      end: o.end ?? null,
      closedAt: o.closedAt ?? null,
      cancelledAt: o.cancelledAt ?? null,
      lastSlotEnd: o.lastSlotEnd ?? null,
    },
    NOW,
  );

describe('chatTimeline', () => {
  it('brouillon : équipe seule, aucune échéance', () => {
    expect(timeline(event_status.draft, { end: at(-100) })).toEqual({
      state: 'team_only',
      effectiveEndAt: null,
      readOnlyAt: null,
      expiresAt: null,
    });
  });

  it('publié : ouvert, échéances prévues sur la dernière mission after', () => {
    const t = timeline(event_status.published, {
      end: at(48),
      lastSlotEnd: at(60),
    });
    expect(t.state).toBe('open');
    expect(t.effectiveEndAt).toEqual(at(60));
    expect(t.readOnlyAt).toEqual(at(84));
    expect(t.expiresAt).toEqual(at(60 + 168));
  });

  it('terminé : une mission after prolonge le salon au-delà de la clôture', () => {
    const t = timeline(event_status.end, {
      end: at(-30),
      closedAt: at(-30),
      lastSlotEnd: at(-10),
    });
    expect(t.state).toBe('open');
    expect(t.readOnlyAt).toEqual(at(14));
  });

  it('terminé : lecture seule après 24 h, expiré après 7 jours', () => {
    expect(timeline(event_status.end, { end: at(-24) }).state).toBe(
      'read_only',
    );
    expect(timeline(event_status.end, { end: at(-23.9) }).state).toBe('open');
    expect(timeline(event_status.end, { end: at(-168) }).state).toBe('expired');
    expect(timeline(event_status.end, { end: at(-167.9) }).state).toBe(
      'read_only',
    );
  });

  it('clôture manuelle tardive : la date de clôture compte', () => {
    const t = timeline(event_status.end, { end: at(-50), closedAt: at(-2) });
    expect(t.state).toBe('open');
  });

  it('annulation : lecture seule immédiate, expiration à 7 jours, créneaux ignorés', () => {
    const t = timeline(event_status.cancelled, {
      end: at(100),
      cancelledAt: at(-1),
      lastSlotEnd: at(100),
    });
    expect(t.state).toBe('read_only');
    expect(t.readOnlyAt).toEqual(at(-1));
    expect(t.expiresAt).toEqual(at(167));
    expect(
      timeline(event_status.cancelled, { cancelledAt: at(-168) }).state,
    ).toBe('expired');
  });
});

describe('assignmentGrantsAccess', () => {
  const cancelledAt = at(-1);
  it.each([
    assignment_status.active,
    assignment_status.change_pending,
    assignment_status.cancellation_requested,
    assignment_status.completed,
    assignment_status.no_show,
  ])('%s donne accès', (status) => {
    expect(assignmentGrantsAccess({ status, cancelled_at: null }, null)).toBe(
      true,
    );
  });

  it('annulée avant : aucun accès ; annulée par l’annulation de l’événement : accès', () => {
    const cancelled = assignment_status.cancelled;
    expect(
      assignmentGrantsAccess({ status: cancelled, cancelled_at: at(-2) }, null),
    ).toBe(false);
    expect(
      assignmentGrantsAccess(
        { status: cancelled, cancelled_at: at(-2) },
        cancelledAt,
      ),
    ).toBe(false);
    expect(
      assignmentGrantsAccess(
        { status: cancelled, cancelled_at: cancelledAt },
        cancelledAt,
      ),
    ).toBe(true);
  });
});

describe('resolveChatAccess', () => {
  const base: ChatAccessInput = {
    userId: 10,
    deleted: false,
    timeline: timeline(event_status.published, { end: at(10) }),
    organizationActive: true,
    principalId: 1,
    isOrganizationMember: false,
    isCoOrganizer: false,
    hasVolunteerAccess: false,
  };

  it('tiers : aucun rôle', () => {
    expect(resolveChatAccess(base).role).toBeNull();
  });

  it('bénévole : lecture et écriture, aucune fonction d’animation', () => {
    const a = resolveChatAccess({ ...base, hasVolunteerAccess: true });
    expect(a.role).toBe('volunteer');
    expect(a.permissions).toMatchObject({
      read: true,
      write: true,
      announce: false,
      pin: false,
      moderate: false,
      manageCoOrganizers: false,
    });
  });

  it('co-organisateur : animation et modération, pas de gestion des co-organisateurs', () => {
    const a = resolveChatAccess({ ...base, isCoOrganizer: true });
    expect(a.role).toBe('co_organizer');
    expect(a.permissions).toMatchObject({
      announce: true,
      pin: true,
      mentionGroups: true,
      moderate: true,
      manageCoOrganizers: false,
      transferPrincipal: false,
    });
  });

  it('gestionnaire : coordination et modération, sans gestion des co-organisateurs', () => {
    const a = resolveChatAccess({ ...base, isOrganizationMember: true });
    expect(a.role).toBe('manager');
    expect(a.permissions).toMatchObject({
      write: true,
      announce: true,
      pin: true,
      mentionGroups: true,
      moderate: true,
      manageCoOrganizers: false,
      transferPrincipal: false,
    });
  });

  it('principal : toutes les fonctions', () => {
    const a = resolveChatAccess({ ...base, userId: 1 });
    expect(a.role).toBe('principal');
    expect(a.permissions.manageCoOrganizers).toBe(true);
    expect(a.permissions.transferPrincipal).toBe(true);
  });

  it('brouillon : bénévole affecté refusé, équipe admise', () => {
    const draft = timeline(event_status.draft);
    expect(
      resolveChatAccess({ ...base, timeline: draft, hasVolunteerAccess: true })
        .role,
    ).toBeNull();
    expect(
      resolveChatAccess({
        ...base,
        timeline: draft,
        isOrganizationMember: true,
      }).permissions.write,
    ).toBe(true);
  });

  it('lecture seule : lecture, signalement et modération ; ni écriture ni épinglage', () => {
    const a = resolveChatAccess({
      ...base,
      userId: 1,
      timeline: timeline(event_status.end, { end: at(-30) }),
    });
    expect(a.permissions).toMatchObject({
      read: true,
      report: true,
      moderate: true,
      write: false,
      pin: false,
      announce: false,
    });
  });

  it('expiré : rôle connu, aucun droit', () => {
    const a = resolveChatAccess({
      ...base,
      hasVolunteerAccess: true,
      timeline: timeline(event_status.end, { end: at(-200) }),
    });
    expect(a.role).toBe('volunteer');
    expect(a.permissions.read).toBe(false);
  });

  it('association suspendue : équipe en lecture seule, bénévole refusé', () => {
    expect(
      resolveChatAccess({
        ...base,
        organizationActive: false,
        hasVolunteerAccess: true,
      }).role,
    ).toBeNull();
    const team = resolveChatAccess({
      ...base,
      organizationActive: false,
      userId: 1,
    });
    expect(team.permissions).toMatchObject({ read: true, write: false });
  });

  it('compte supprimé ou bénévole exclu (7h) : aucun accès', () => {
    expect(
      resolveChatAccess({ ...base, userId: 1, deleted: true }).role,
    ).toBeNull();
    expect(
      resolveChatAccess({ ...base, hasVolunteerAccess: true, excluded: true })
        .role,
    ).toBeNull();
  });
});
