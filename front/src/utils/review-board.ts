/**
 * Vue d'évaluation centralisée des bénévoles d'un événement (recette UX 3) : règles d'affichage
 * pures (filtres par mission / créneau / état, progression, brouillons). Aucune règle métier :
 * dépôt, modification, révélation et droits restent décidés par l'API (`canSubmit`, `canEdit`).
 */

export interface BoardMission {
  taskId: number;
  taskName: string;
  slotId: number | null;
  start: string | null;
  end: string | null;
}

export interface BoardVolunteer {
  id: number;
  first_name: string;
  last_name: string;
  missions?: BoardMission[];
  review: { status: string; criteria: { punctuality?: number; communication?: number; commitment?: number }; comment: string | null } | null;
  isSelf: boolean;
  canSubmit: boolean;
  canEdit: boolean;
  state: string;
}

/** État affiché et filtrable : à évaluer, enregistrée (encore modifiable), close. */
export type BoardStatus = "todo" | "saved" | "closed";
export type BoardStatusFilter = BoardStatus | "all";

export function boardStatus(v: BoardVolunteer): BoardStatus {
  if (v.canSubmit) return "todo";
  if (v.canEdit) return "saved";
  return "closed";
}

export interface BoardFilters {
  taskId: number | null;
  slotId: number | null;
  status: BoardStatusFilter;
}

export function filterVolunteers<V extends BoardVolunteer>(volunteers: V[], f: BoardFilters): V[] {
  return volunteers.filter((v) => {
    if (f.status !== "all" && boardStatus(v) !== f.status) return false;
    const missions = v.missions ?? [];
    if (f.taskId !== null && !missions.some((m) => m.taskId === f.taskId)) return false;
    if (f.slotId !== null && !missions.some((m) => m.slotId === f.slotId)) return false;
    return true;
  });
}

export interface MissionOption {
  taskId: number;
  taskName: string;
  slots: { slotId: number; start: string; end: string }[];
}

/** Missions et créneaux présents dans la liste (options des filtres), triés. */
export function missionOptions(volunteers: BoardVolunteer[]): MissionOption[] {
  const byTask = new Map<number, MissionOption>();
  for (const v of volunteers)
    for (const m of v.missions ?? []) {
      let opt = byTask.get(m.taskId);
      if (!opt) byTask.set(m.taskId, (opt = { taskId: m.taskId, taskName: m.taskName, slots: [] }));
      if (m.slotId !== null && m.start && m.end && !opt.slots.some((s) => s.slotId === m.slotId))
        opt.slots.push({ slotId: m.slotId, start: m.start, end: m.end });
    }
  const list = [...byTask.values()].sort((a, b) => a.taskName.localeCompare(b.taskName, "fr"));
  for (const o of list) o.slots.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return list;
}

/**
 * Progression : bénévoles évaluables (hors soi-même et participations non retenues) et
 * évaluations déposées parmi eux.
 */
export function boardProgress(volunteers: BoardVolunteer[]): { done: number; total: number; todo: number } {
  const evaluable = volunteers.filter((v) => !v.isSelf && v.state !== "not_eligible");
  return {
    total: evaluable.length,
    done: evaluable.filter((v) => v.review !== null).length,
    todo: evaluable.filter((v) => v.canSubmit).length,
  };
}

export const RATING_CRITERIA = ["punctuality", "communication", "commitment"] as const;
export type RatingKey = (typeof RATING_CRITERIA)[number];

export interface ReviewDraft {
  scores: Partial<Record<RatingKey, number>>;
  comment: string;
}

export const draftComplete = (d: ReviewDraft) => RATING_CRITERIA.every((k) => typeof d.scores[k] === "number");

/** Le brouillon diffère-t-il de l'avis enregistré (ou de rien) ? */
export function draftDirty(d: ReviewDraft, saved: BoardVolunteer["review"]): boolean {
  const comment = d.comment.trim();
  if (!saved) return RATING_CRITERIA.some((k) => d.scores[k] !== undefined) || comment !== "";
  return RATING_CRITERIA.some((k) => d.scores[k] !== saved.criteria[k]) || comment !== (saved.comment ?? "").trim();
}

/** Libellé de chaque note : la valeur n'est jamais transmise par la couleur seule. */
export const RATING_LABELS: Record<number, string> = {
  1: "Insuffisant",
  2: "À améliorer",
  3: "Correct",
  4: "Bien",
  5: "Excellent",
};

// ── Évaluation collective (finitions UX) ────────────────────────────────────────────────────

/**
 * Bénévoles proposés pour une évaluation collective dans le périmètre (mission, créneau ou
 * événement complet) : SEULEMENT ceux que l'équipe peut encore évaluer (`canSubmit` décidé par
 * l'API : participation validée, délai ouvert, aucun avis déjà déposé, jamais soi-même). Un
 * bénévole présent sur plusieurs missions ou créneaux n'apparaît qu'une fois (une ligne par
 * bénévole et événement).
 */
export function collectiveCandidates<V extends BoardVolunteer>(volunteers: V[], scope: Pick<BoardFilters, "taskId" | "slotId">): V[] {
  const inScope = filterVolunteers(volunteers, { ...scope, status: "all" });
  const seen = new Set<number>();
  return inScope.filter((v) => {
    if (!v.canSubmit || v.isSelf || seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  });
}

/** Bénévoles du périmètre non proposés, par motif (aide à la compréhension). */
export function collectiveExcluded(volunteers: BoardVolunteer[], scope: Pick<BoardFilters, "taskId" | "slotId">) {
  const inScope = filterVolunteers(volunteers, { ...scope, status: "all" }).filter((v) => !v.canSubmit || v.isSelf);
  return {
    alreadyReviewed: inScope.filter((v) => !v.isSelf && v.review !== null).length,
    self: inScope.filter((v) => v.isSelf).length,
    closed: inScope.filter((v) => !v.isSelf && v.review === null).length,
  };
}

/** Délai d'attente demandé par l'API (en-tête Retry-After, secondes), borné à 65 s. */
export function retryAfterMs(header: unknown, fallbackSeconds = 30): number {
  const seconds = Number(header);
  return Math.min(Number.isFinite(seconds) && seconds > 0 ? seconds : fallbackSeconds, 65) * 1000;
}
