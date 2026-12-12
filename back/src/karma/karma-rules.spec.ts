import {
  foldBalance,
  KARMA_SCALE,
  KarmaFact,
  planOperations,
  replayLedger,
  targetKey,
  volunteerTargets,
} from './karma-rules';

const fact = (
  id: number,
  kind: KarmaFact['kind'],
  status: KarmaFact['status'] = 'confirmed',
  assignment_id = id,
  decided_by_id: number | null = 99,
): KarmaFact => ({
  id,
  user_id: 1,
  kind,
  status,
  assignment_id,
  decided_by_id,
});

describe('karma-rules (lot 6a)', () => {
  it('barème v1 : valeurs fixes, capital 100, bornes [0, 200]', () => {
    expect(KARMA_SCALE).toMatchObject({
      version: 1,
      initial: 100,
      min: 0,
      max: 200,
      participation: 10,
      lateReplacement: 5,
      lateWithdrawal: -5,
      noShow: -15,
      eventCompleted: 10,
    });
  });

  it('repli borné : gain au plafond et pénalité au plancher absorbés, mouvements futurs intacts', () => {
    expect(foldBalance([95, 10])).toBe(200);
    expect(foldBalance([95, 10, -15])).toBe(185);
    expect(foldBalance([-90, -15])).toBe(0);
    expect(foldBalance([-90, -15, 10])).toBe(10);
  });

  it('sanction toujours effective après de nombreuses participations au plafond', () => {
    const many = Array.from({ length: 40 }, () => 10);
    expect(foldBalance(many)).toBe(200);
    expect(foldBalance([...many, -15])).toBe(185);
    expect(foldBalance([...many, -15, -5])).toBe(180);
  });

  it('correction : exactement « comme si » le mouvement compensé n’avait jamais existé', () => {
    const g = (id: number, amount: number) => ({
      id,
      operation: 'grant' as const,
      amount,
      reverses_id: null,
    });
    const r = (id: number, reverses: number) => ({
      id,
      operation: 'revoke' as const,
      amount: 0,
      reverses_id: reverses,
    });
    // 195 → +10 (effet 5) → +10 (effet 0) → compensation du 1er gain : 200, pas 195
    const capped = replayLedger([g(1, 95), g(2, 10), g(3, 10), r(4, 2)]);
    expect(capped.entries.map((e) => e.applied)).toEqual([95, 5, 0, 0]);
    expect(capped.balance).toBe(foldBalance([95, 10]));
    // Plafond, sanction, puis compensation d'un gain plafonné : sanction intacte
    const s = replayLedger([g(1, 95), g(2, 10), g(3, -15), r(4, 2)]);
    expect(s.entries.map((e) => e.balanceAfter)).toEqual([195, 200, 185, 180]);
    expect(s.balance).toBe(foldBalance([95, -15]));
    // Plancher : pénalité tronquée (−10), gain, puis compensation de la pénalité
    const f = replayLedger([g(1, -90), g(2, -15), g(3, 10), r(4, 2)]);
    expect(f.entries.map((e) => e.balanceAfter)).toEqual([10, 0, 10, 20]);
    expect(f.balance).toBe(foldBalance([-90, 10]));
    // Somme des effets = solde − capital (historique cohérent)
    for (const x of [capped, s, f])
      expect(x.entries.reduce((t, e) => t + e.applied, 0)).toBe(
        x.balance - 100,
      );
  });

  it('rejeu déterministe du registre depuis le capital initial', () => {
    const rows = [
      { id: 1, operation: 'grant' as const, amount: -15, reverses_id: null },
      { id: 2, operation: 'grant' as const, amount: 10, reverses_id: null },
      { id: 3, operation: 'revoke' as const, amount: 15, reverses_id: 1 },
    ];
    const a = replayLedger(rows);
    expect(a.balance).toBe(110);
    expect(replayLedger([...rows].reverse())).toEqual(a);
    expect(a.entries.map((e) => e.applied)).toEqual([-15, 10, 15]);
  });

  it('participation : une seule récompense par événement, quel que soit le nombre de missions', () => {
    const targets = volunteerTargets(7, [
      fact(1, 'participation'),
      fact(2, 'participation'),
      fact(3, 'participation'),
    ]);
    expect(targets).toEqual([
      expect.objectContaining({
        origin: 'participation',
        subjectId: 7,
        amount: 10,
        sourceId: 1,
      }),
    ]);
  });

  it('participation validée par le bénévole lui-même : jamais récompensée', () => {
    expect(
      volunteerTargets(7, [fact(1, 'participation', 'confirmed', 1, 1)]),
    ).toEqual([]);
    // Décideur anonymisé depuis (NULL) : fait validé conservé
    expect(
      volunteerTargets(7, [fact(1, 'participation', 'confirmed', 1, null)]),
    ).toHaveLength(1);
  });

  it('faits en attente ou écartés : aucune valeur', () => {
    expect(
      volunteerTargets(7, [
        fact(1, 'participation', 'pending'),
        fact(2, 'no_show', 'pending'),
        fact(3, 'no_show', 'dismissed'),
        fact(4, 'late_withdrawal', 'dismissed'),
        fact(5, 'late_replacement', 'pending'),
      ]),
    ).toEqual([]);
  });

  it('bonus de remplacement : une fois par événement, seulement avec participation retenue', () => {
    expect(
      volunteerTargets(7, [
        fact(1, 'late_replacement'),
        fact(2, 'late_replacement'),
      ]),
    ).toEqual([]);
    const t = volunteerTargets(7, [
      fact(1, 'participation'),
      fact(2, 'late_replacement'),
      fact(3, 'late_replacement'),
    ]);
    expect(t.map((x) => [x.origin, x.amount])).toEqual([
      ['participation', 10],
      ['late_replacement', 5],
    ]);
  });

  it('sanctions : une par engagement, absence prioritaire, engagements distincts cumulés', () => {
    const t = volunteerTargets(7, [
      fact(1, 'no_show', 'confirmed', 40),
      fact(2, 'late_withdrawal', 'confirmed', 40),
      fact(3, 'late_withdrawal', 'confirmed', 41),
    ]);
    expect(t.map((x) => [x.origin, x.subjectId, x.amount])).toEqual([
      ['missed_commitment', 40, -15],
      ['missed_commitment', 41, -5],
    ]);
  });

  it('plan : idempotent, compensation puis attribution si la valeur change', () => {
    const target = volunteerTargets(7, [fact(1, 'no_show', 'confirmed', 40)]);
    const grant = {
      origin: 'missed_commitment' as const,
      subjectId: 40,
      entryId: 9,
      amount: -15,
      applied: -15,
      lastSeq: 1,
    };
    const seq = new Map([[targetKey(grant), 1]]);
    expect(planOperations([grant], seq, target)).toEqual([]);
    const lw = volunteerTargets(7, [
      fact(2, 'late_withdrawal', 'confirmed', 40),
    ]);
    expect(
      planOperations([grant], seq, lw).map((o) => [o.operation, o.seq]),
    ).toEqual([
      ['revoke', 2],
      ['grant', 3],
    ]);
    expect(planOperations([grant], seq, [])).toEqual([
      { operation: 'revoke', grant, seq: 2 },
    ]);
    // Ré-attribution après compensation : rang suivant, jamais réutilisé
    expect(
      planOperations([], new Map([[targetKey(grant), 2]]), target)[0].seq,
    ).toBe(3);
  });
});
