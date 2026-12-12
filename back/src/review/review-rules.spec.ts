import {
  submitState,
  DAY_MS,
  deriveStatus,
  revealDue,
  summarize,
  toColumns,
  windowBounds,
} from './review-rules';

const d = (iso: string) => new Date(iso);

describe('Règles des évaluations (6c)', () => {
  it('fenêtre : plus tardive de la clôture et de la validation, + 30 j', () => {
    const late = windowBounds(
      d('2026-11-01T10:00:00Z'),
      d('2026-11-05T10:00:00Z'),
    );
    expect(late.opened_at).toEqual(d('2026-11-05T10:00:00Z'));
    expect(late.deadline_at.getTime() - late.opened_at.getTime()).toBe(
      30 * DAY_MS,
    );
    const early = windowBounds(
      d('2026-11-01T10:00:00Z'),
      d('2026-10-30T10:00:00Z'),
    );
    expect(early.opened_at).toEqual(d('2026-11-01T10:00:00Z'));
  });

  it('statut : invalidée > masquée > publiée > en attente', () => {
    const now = new Date();
    expect(deriveStatus(false, { published_at: now, hidden_at: now })).toBe(
      'invalidated',
    );
    expect(deriveStatus(true, { published_at: now, hidden_at: now })).toBe(
      'hidden',
    );
    expect(deriveStatus(true, { published_at: now, hidden_at: null })).toBe(
      'published',
    );
    expect(deriveStatus(true, { published_at: null, hidden_at: null })).toBe(
      'pending',
    );
  });

  it('révélation : deux avis, échéance, ou déjà faite', () => {
    const now = d('2026-11-10T00:00:00Z');
    const open = { revealed_at: null, deadline_at: d('2026-11-20T00:00:00Z') };
    expect(revealDue(open, ['volunteer_review'], now)).toBe(false);
    expect(
      revealDue(open, ['volunteer_review', 'organization_review'], now),
    ).toBe(true);
    expect(revealDue({ ...open, deadline_at: now }, [], now)).toBe(true);
    expect(revealDue({ ...open, revealed_at: now }, [], now)).toBe(true);
  });

  it('agrégat : aucune note sans avis, moyenne globale à poids égaux, sans arrondi', () => {
    expect(summarize('organization_review')).toEqual({
      count: 0,
      overall: null,
      criteria: { organization: null, welcome: null, communication: null },
    });
    const s = summarize('volunteer_review', {
      count: 3,
      avg1: 4,
      avg2: 3.5,
      avg3: 5,
    });
    expect(s.overall).toBeCloseTo(12.5 / 3, 10);
    expect(s.criteria).toEqual({
      punctuality: 4,
      communication: 3.5,
      commitment: 5,
    });
  });

  it('colonnes dans l’ordre des critères du sens', () => {
    expect(
      toColumns('organization_review', {
        organization: 1,
        welcome: 2,
        communication: 3,
      }),
    ).toEqual({ criterion_1: 1, criterion_2: 2, criterion_3: 3 });
  });
});

describe('submitState (lot 6e)', () => {
  const now = new Date('2026-11-19T12:00:00Z');
  const future = new Date('2026-11-25T12:00:00Z');
  const past = new Date('2026-11-01T12:00:00Z');
  const base = {
    eligible: true,
    deadlineAt: future,
    now,
    ownStatus: null,
    blocked: null,
  };
  it.each([
    [{}, 'can_submit'],
    [{ ownStatus: 'pending' }, 'editable'],
    [{ ownStatus: 'pending', deadlineAt: past }, 'submitted'],
    [{ ownStatus: 'published' }, 'submitted'],
    [{ ownStatus: 'hidden' }, 'submitted'],
    [{ deadlineAt: past }, 'expired'],
    [{ blocked: 'own_organization' }, 'own_organization'],
    [{ blocked: 'self', deadlineAt: past }, 'self'],
    [{ eligible: false }, 'not_eligible'],
    [{ eligible: false, ownStatus: 'invalidated' }, 'not_eligible'],
  ] as const)('%o → %s', (over, expected) => {
    expect(submitState({ ...base, ...over })).toBe(expected);
  });
});
