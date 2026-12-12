import type {
  karma_event_kind,
  karma_event_status,
  karma_origin,
} from 'prisma/generated/prisma/enums';

/**
 * Barème du karma (lot 6a), versionné : chaque mouvement enregistre `scale_version`. Un futur
 * barème ne réécrit jamais l'historique ; une compensation annule l'effet réellement appliqué
 * par le mouvement visé, quel que soit le barème courant.
 *
 * Valeurs fixes, jamais proportionnelles à la durée : une heure ou dix heures valent pareil.
 */
export const KARMA_SCALE = {
  version: 1,
  initial: 100,
  min: 0,
  max: 200,
  /** Bénévole : participation validée, une fois par événement */
  participation: 10,
  /** Bénévole : remplacement tardif réalisé, une fois par événement (en plus de la participation) */
  lateReplacement: 5,
  /** Bénévole : désistement tardif injustifié, pénalité retenue par l'équipe */
  lateWithdrawal: -5,
  /** Bénévole : absence injustifiée confirmée */
  noShow: -15,
  /** Association : événement réalisé et clôturé, au moins une participation validée */
  eventCompleted: 10,
} as const;

export const clampKarma = (value: number) =>
  Math.min(KARMA_SCALE.max, Math.max(KARMA_SCALE.min, value));

/**
 * Règle des bornes (lot 6a, révisée) — « repli des mouvements en vigueur » :
 *  - le solde est TOUJOURS le repli borné, depuis le capital initial et dans l'ordre
 *    chronologique (`id`), des seules attributions en vigueur (non compensées) :
 *    s = initial ; pour chaque montant m : s = clamp(s + m) ;
 *  - une attribution est ajoutée en fin de liste, une compensation retire l'attribution visée ;
 *    l'effet enregistré (`applied`) est la différence de solde ainsi produite.
 * Conséquences : une correction fait exactement « comme si » le mouvement annulé n'avait
 * jamais existé (aucun point perdu ni fantôme, même avec plusieurs mouvements plafonnés entre
 * temps) ; une sanction a toujours un effet réel dès que le solde est au-dessus du plancher,
 * quel que soit le nombre de participations accumulées au plafond ; un gain au plafond ou une
 * pénalité au plancher sont sans effet mais ne bloquent aucun mouvement futur. Le solde ne
 * dépend que de l'ensemble ordonné des attributions en vigueur : rejeu déterministe.
 */
export function foldBalance(amounts: number[]): number {
  let balance: number = KARMA_SCALE.initial;
  for (const m of amounts) balance = clampKarma(balance + m);
  return balance;
}

export interface LedgerRow {
  id: number;
  operation: 'grant' | 'revoke';
  amount: number;
  reverses_id: number | null;
}

/**
 * Rejoue un registre complet (ordre des `id`) : effets et soldes successifs. Sert au contrôle
 * d'intégrité et aux tests ; le service applique la même règle mouvement par mouvement.
 */
export function replayLedger(rows: LedgerRow[]) {
  const active: { id: number; amount: number }[] = [];
  let balance: number = KARMA_SCALE.initial;
  const entries: { id: number; applied: number; balanceAfter: number }[] = [];
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    if (row.operation === 'grant')
      active.push({ id: row.id, amount: row.amount });
    else {
      const k = active.findIndex((g) => g.id === row.reverses_id);
      if (k >= 0) active.splice(k, 1);
    }
    const next = foldBalance(active.map((g) => g.amount));
    entries.push({ id: row.id, applied: next - balance, balanceAfter: next });
    balance = next;
  }
  return { balance, entries };
}

/** Valeur attendue d'une origine métier, déduite des faits confirmés. */
export interface KarmaTarget {
  origin: karma_origin;
  subjectId: number;
  amount: number;
  assignmentId: number | null;
  sourceId: number | null;
  sourceKind: karma_event_kind | null;
}

export interface KarmaFact {
  id: number;
  user_id: number;
  kind: karma_event_kind;
  status: karma_event_status;
  assignment_id: number | null;
  decided_by_id: number | null;
}

/**
 * Fait positif (participation, bonus) recevable : jamais décidé par le bénévole lui-même
 * (défense en profondeur ; le pointage de sa propre mission est déjà refusé au lot 4). Un
 * décideur anonymisé depuis (NULL) ne remet pas en cause un fait validé.
 */
export const validatedByOther = (f: KarmaFact) =>
  f.decided_by_id === null || f.decided_by_id !== f.user_id;

export const targetKey = (t: { origin: karma_origin; subjectId: number }) =>
  `${t.origin}:${t.subjectId}`;

/**
 * Valeurs attendues pour un bénévole sur un événement, à partir des faits du lot 4 :
 *  - participation : au moins une participation confirmée (présence ou départ anticipé
 *    validés), une seule récompense quel que soit le nombre de tâches ou créneaux ;
 *  - late_replacement : bonus confirmé ET participation retenue, une fois par événement ;
 *  - missed_commitment : par affectation, absence injustifiée (−15) sinon désistement tardif
 *    retenu (−5) ; jamais deux sanctions pour un même engagement.
 * Les faits `pending` / `dismissed` (justifiés, écartés, en attente) ne comptent jamais ; une
 * participation ou un bonus validé par le bénévole lui-même non plus.
 */
export function volunteerTargets(
  eventId: number,
  facts: KarmaFact[],
): KarmaTarget[] {
  const confirmed = facts
    .filter((f) => f.status === 'confirmed')
    .sort((a, b) => a.id - b.id);
  const first = (kind: karma_event_kind) =>
    confirmed.find((f) => f.kind === kind && validatedByOther(f));
  const targets: KarmaTarget[] = [];
  const participation = first('participation');
  if (participation) {
    targets.push({
      origin: 'participation',
      subjectId: eventId,
      amount: KARMA_SCALE.participation,
      assignmentId: participation.assignment_id,
      sourceId: participation.id,
      sourceKind: 'participation',
    });
    const bonus = first('late_replacement');
    if (bonus)
      targets.push({
        origin: 'late_replacement',
        subjectId: eventId,
        amount: KARMA_SCALE.lateReplacement,
        assignmentId: bonus.assignment_id,
        sourceId: bonus.id,
        sourceKind: 'late_replacement',
      });
  }
  const byAssignment = new Map<number, KarmaFact[]>();
  for (const f of confirmed) {
    if (f.assignment_id === null) continue;
    if (f.kind !== 'no_show' && f.kind !== 'late_withdrawal') continue;
    byAssignment.set(f.assignment_id, [
      ...(byAssignment.get(f.assignment_id) ?? []),
      f,
    ]);
  }
  for (const [assignmentId, list] of byAssignment) {
    const fact =
      list.find((f) => f.kind === 'no_show') ??
      list.find((f) => f.kind === 'late_withdrawal')!;
    targets.push({
      origin: 'missed_commitment',
      subjectId: assignmentId,
      amount:
        fact.kind === 'no_show'
          ? KARMA_SCALE.noShow
          : KARMA_SCALE.lateWithdrawal,
      assignmentId,
      sourceId: fact.id,
      sourceKind: fact.kind,
    });
  }
  return targets;
}

/** État courant d'une origine dans le registre : dernier mouvement d'attribution non compensé. */
export interface ActiveGrant {
  origin: karma_origin;
  subjectId: number;
  entryId: number;
  amount: number;
  applied: number;
  lastSeq: number;
}

export type KarmaOperation =
  | { operation: 'revoke'; grant: ActiveGrant; seq: number }
  | { operation: 'grant'; target: KarmaTarget; seq: number };

/**
 * Opérations à écrire pour aligner le registre sur les valeurs attendues (idempotent : aucune
 * opération si tout est déjà aligné). Valeur modifiée = compensation puis nouvelle attribution.
 * `lastSeq` : dernier rang connu par clé (attribution compensée comprise).
 */
export function planOperations(
  active: ActiveGrant[],
  lastSeq: Map<string, number>,
  targets: KarmaTarget[],
): KarmaOperation[] {
  const want = new Map(targets.map((t) => [targetKey(t), t]));
  const have = new Map(active.map((g) => [targetKey(g), g]));
  const keys = [...new Set([...have.keys(), ...want.keys()])].sort();
  const ops: KarmaOperation[] = [];
  for (const key of keys) {
    const g = have.get(key);
    const t = want.get(key);
    if (g && t && g.amount === t.amount) continue;
    let seq = lastSeq.get(key) ?? 0;
    if (g) ops.push({ operation: 'revoke', grant: g, seq: ++seq });
    if (t) ops.push({ operation: 'grant', target: t, seq: ++seq });
  }
  return ops;
}
