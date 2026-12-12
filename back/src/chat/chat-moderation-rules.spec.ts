import {
  ESCALATION_DELAY_MS,
  canExclude,
  canReporterEscalate,
  cleanText,
  openKey,
  outranks,
  reportRoute,
  retentionEnd,
  targetRank,
} from './chat-moderation-rules';
import { previewToken, verifyPreviewToken } from './chat-preview';

describe('hiérarchie de modération', () => {
  it('principal = gestionnaires > co-organisateurs > bénévoles, jamais sur soi', () => {
    expect(outranks('principal', 1, 2, 'co_organizer')).toBe(true);
    expect(outranks('principal', 1, 2, 'manager')).toBe(false);
    expect(outranks('manager', 1, 2, 'principal')).toBe(false);
    expect(outranks('manager', 1, 2, 'co_organizer')).toBe(true);
    expect(outranks('co_organizer', 1, 2, 'volunteer')).toBe(true);
    expect(outranks('manager', 1, 2, 'volunteer')).toBe(true);
    expect(outranks('co_organizer', 1, 2, 'principal')).toBe(false);
    expect(outranks('co_organizer', 1, 2, 'co_organizer')).toBe(false);
    expect(outranks('volunteer', 1, 2, 'volunteer')).toBe(false);
    expect(outranks('principal', 1, 1, 'principal')).toBe(false);
  });

  it('rang protégé = max(rôle courant, rôle figé du contenu)', () => {
    // Ancien co-organisateur redevenu bénévole : ses messages d'équipe restent protégés
    expect(targetRank('volunteer', 'co_organizer')).toBe(2);
    expect(outranks('co_organizer', 1, 2, 'volunteer', 'co_organizer')).toBe(
      false,
    );
    expect(outranks('principal', 1, 2, 'volunteer', 'co_organizer')).toBe(true);
    // Compte parti (aucun rôle courant) : rôle figé
    expect(outranks('co_organizer', 1, 2, null, 'volunteer')).toBe(true);
    // Auteur anonymisé
    expect(outranks('co_organizer', 1, null, null, 'volunteer')).toBe(true);
  });

  it('exclusion : principal seul, bénévoles seuls, jamais soi-même', () => {
    expect(canExclude('principal', 1, 2, false)).toBe(true);
    expect(canExclude('principal', 1, 2, true)).toBe(false);
    expect(canExclude('co_organizer', 1, 2, false)).toBe(false);
    expect(canExclude('manager', 1, 2, false)).toBe(false);
    expect(canExclude('principal', 1, 1, false)).toBe(false);
  });
});

describe('circuit des signalements', () => {
  const base = {
    toAdmin: false,
    targetType: 'message' as const,
    reason: 'spam' as const,
    targetRole: 'volunteer' as const,
  };
  it('incident ordinaire visant un bénévole : équipe', () => {
    expect(reportRoute(base)).toEqual({ route: 'team', routeReason: null });
  });
  it('administration : demande directe, équipe visée, gravité, contestation', () => {
    expect(reportRoute({ ...base, toAdmin: true }).routeReason).toBe('direct');
    expect(
      reportRoute({ ...base, targetRole: 'co_organizer' }).routeReason,
    ).toBe('team_member');
    expect(reportRoute({ ...base, targetRole: 'principal' }).route).toBe(
      'admin',
    );
    expect(reportRoute({ ...base, targetRole: 'manager' }).route).toBe('admin');
    expect(reportRoute({ ...base, reason: 'threat' }).routeReason).toBe(
      'grave',
    );
    expect(reportRoute({ ...base, reason: 'discrimination' }).route).toBe(
      'admin',
    );
    expect(reportRoute({ ...base, targetType: 'moderation' }).routeReason).toBe(
      'contest',
    );
  });
  it('transmission par le déclarant après 72 h sans décision', () => {
    const created = new Date('2026-11-01T10:00:00Z');
    const r = { route: 'team' as const, status: 'open', created_at: created };
    expect(
      canReporterEscalate(
        r,
        new Date(created.getTime() + ESCALATION_DELAY_MS - 1),
      ),
    ).toBe(false);
    expect(
      canReporterEscalate(r, new Date(created.getTime() + ESCALATION_DELAY_MS)),
    ).toBe(true);
    expect(
      canReporterEscalate({ ...r, status: 'upheld' }, new Date('2026-12-01')),
    ).toBe(false);
    expect(
      canReporterEscalate({ ...r, route: 'admin' }, new Date('2026-12-01')),
    ).toBe(false);
  });
  it('un dossier ouvert par déclarant et cible', () => {
    expect(
      openKey(4, { targetType: 'message', messageId: 9, eventId: 1 }),
    ).toBe('4:m9');
    expect(
      openKey(4, { targetType: 'announcement', messageId: 9, eventId: 1 }),
    ).toBe('4:m9');
    expect(
      openKey(4, { targetType: 'attachment', attachmentId: 3, eventId: 1 }),
    ).toBe('4:a3');
    expect(openKey(4, { targetType: 'behavior', userId: 7, eventId: 2 })).toBe(
      '4:u7:e2',
    );
    expect(
      openKey(4, { targetType: 'moderation', moderationId: 5, eventId: 2 }),
    ).toBe('4:d5');
  });
});

describe('conservation et motifs', () => {
  it('trois mois calendaires après la résolution (fin de mois bornée)', () => {
    expect(
      retentionEnd(new Date('2026-11-19T12:00:00Z'), 3).toISOString(),
    ).toBe('2027-02-19T12:00:00.000Z');
    expect(
      retentionEnd(new Date('2026-11-30T08:00:00Z'), 3).toISOString(),
    ).toBe('2027-02-28T08:00:00.000Z');
  });
  it('motif obligatoire, borné, caractères de contrôle retirés', () => {
    expect(cleanText('  Propos \u0007insultants  ', 3, 500)).toBe(
      'Propos insultants',
    );
    expect(() => cleanText('  a ', 3, 500)).toThrow('obligatoire');
    expect(() => cleanText('x'.repeat(501), 3, 500)).toThrow('trop long');
    expect(() => cleanText(undefined, 3, 500)).toThrow('obligatoire');
  });
});

describe('jetons d’aperçu (7j)', () => {
  const previous = process.env.SECRET_KEY;
  beforeAll(() => (process.env.SECRET_KEY = 'test-secret'));
  afterAll(() => (process.env.SECRET_KEY = previous));

  it('liés au fichier et au compte, expirés après 60 s, falsification refusée', () => {
    const now = Date.now();
    const { token } = previewToken(12, 34, now);
    expect(verifyPreviewToken(token, 12, now + 1000)).toBe(34);
    expect(verifyPreviewToken(token, 13, now + 1000)).toBeNull();
    expect(verifyPreviewToken(token, 12, now + 61_000)).toBeNull();
    const [id, , exp, mac] = token.split('.');
    expect(verifyPreviewToken(`${id}.35.${exp}.${mac}`, 12, now)).toBeNull();
    expect(verifyPreviewToken('n.importe.quoi', 12, now)).toBeNull();
  });
});
