// Règles d'affichage de l'espace « Mon engagement » (lot 6d.1).
// Aucune règle métier ici : seuils, soldes et états viennent de l'API ; on ne fait que classer
// et libeller. Module sans import d'exécution (testé par `npm run test:unit`).
import type {
  BadgeDefinition,
  BadgeTier,
  BadgeTrack,
  EarnedBadge,
  KarmaEntry,
  ReviewWindowItem,
} from "../interfaces/Engagement";
import type { ReviewStatus } from "../interfaces/Feedback";

// ── Badges ─────────────────────────────────────────────────────────────────────────────

export type BadgeGroup = "participation" | "category" | "domain" | "special";

export const BADGE_GROUPS: { key: BadgeGroup; title: string; description: string }[] = [
  { key: "participation", title: "Participation", description: "Événements auxquels votre participation a été validée." },
  { key: "category", title: "Catégories de missions", description: "Missions réalisées dans une même catégorie." },
  { key: "domain", title: "Domaines", description: "Événements réalisés dans un même domaine." },
  { key: "special", title: "Réalisations spéciales", description: "Remplacements, diversité des missions, domaines et associations." },
];

type Classifiable = Pick<BadgeDefinition, "family" | "criterion">;

/** Famille d'affichage : général « événements » = participation, autres généraux = spéciales. */
export function badgeGroup(b: Classifiable): BadgeGroup {
  if (b.family.endsWith("_category")) return "category";
  if (b.family.endsWith("_domain")) return "domain";
  if (b.criterion === "events") return "participation";
  return "special";
}

export const TIER_LABELS: Record<BadgeTier, string> = { bronze: "Bronze", silver: "Argent", gold: "Or" };

export type BadgeFilter = "all" | "earned" | "progress";

/** Obtenu : au moins un palier ; en progression : un palier suivant déjà entamé. */
export function matchesFilter(track: BadgeTrack, filter: BadgeFilter): boolean {
  if (filter === "earned") return track.best !== null;
  if (filter === "progress") return track.next !== null && track.current > 0;
  return true;
}

/** Part du palier suivant atteinte, de 0 à 1 (seuil renvoyé par l'API). */
export function progressRatio(track: BadgeTrack): number {
  if (!track.next) return 1;
  if (track.next.threshold <= 0) return 0;
  return Math.min(Math.max(track.current / track.next.threshold, 0), 1);
}

/** Prochains badges : pistes entamées d'abord, les plus proches du palier suivant. */
export function nextBadges(tracks: BadgeTrack[], count = 3): BadgeTrack[] {
  return tracks
    .filter((t) => t.next !== null)
    .sort(
      (a, b) =>
        Number(b.current > 0) - Number(a.current > 0) ||
        progressRatio(b) - progressRatio(a) ||
        a.next!.remaining - b.next!.remaining,
    )
    .slice(0, count);
}

/** Familles des badges associatifs (lot 6d.2). */
export type OrganizationBadgeGroup = "realized" | "domain" | "mobilization" | "general";

export const ORGANIZATION_BADGE_GROUPS: { key: OrganizationBadgeGroup; title: string; description: string }[] = [
  { key: "realized", title: "Événements réalisés", description: "Événements clôturés avec au moins une participation validée." },
  { key: "domain", title: "Domaines", description: "Événements réalisés dans un même domaine." },
  { key: "mobilization", title: "Mobilisation des bénévoles", description: "Bénévoles différents mobilisés sur des événements réalisés." },
  { key: "general", title: "Réalisations générales", description: "Communauté de bénévoles réunie au fil des événements." },
];

/** Classement d'un badge associatif ; critère « événements réalisés » = famille dédiée. */
export function organizationBadgeGroup(b: Classifiable): OrganizationBadgeGroup {
  if (b.family === "organization_domain") return "domain";
  if (b.family === "organization_mobilization") return "mobilization";
  if (b.criterion === "realized_events") return "realized";
  return "general";
}

/** Valeur courante d'un critère général (ex. événements, associations) ; null si absent. */
export function criterionValue(tracks: BadgeTrack[], criterion: string): number | null {
  const track = tracks.find((t) => t.criterion === criterion && t.refKey === null);
  return track ? track.current : null;
}

const UNITS: Record<string, [string, string]> = {
  events: ["événement", "événements"],
  category_events: ["événement", "événements"],
  domain_events: ["événement", "événements"],
  late_replacements: ["remplacement", "remplacements"],
  distinct_categories: ["catégorie", "catégories"],
  distinct_domains: ["domaine", "domaines"],
  distinct_organizations: ["association", "associations"],
  realized_events: ["événement réalisé", "événements réalisés"],
  domain_realized_events: ["événement réalisé", "événements réalisés"],
  distinct_volunteers: ["bénévole", "bénévoles"],
};

/** Reste à faire avant le palier suivant (« Encore 3 événements »). */
export function remainingText(criterion: string, remaining: number): string {
  const [one, many] = UNITS[criterion] ?? ["étape", "étapes"];
  return `Encore ${remaining.toLocaleString("fr-FR")} ${remaining > 1 ? many : one}`;
}

/** Badges obtenus retirés du catalogue : acquis conservés, présentés à part. */
export const archivedBadges = (earned: EarnedBadge[]) => earned.filter((b) => b.archived);

// ── Karma ──────────────────────────────────────────────────────────────────────────────

export type KarmaKind = "gain" | "penalty" | "correction";

/** Compensation (`revoke`) = correction ; sinon gain ou pénalité selon le montant nominal. */
export function karmaKind(entry: Pick<KarmaEntry, "operation" | "amount">): KarmaKind {
  if (entry.operation === "revoke") return "correction";
  return entry.amount < 0 ? "penalty" : "gain";
}

const ORIGIN_LABELS: Record<string, string> = {
  participation: "Participation validée",
  late_replacement: "Remplacement de dernière minute",
  event_completed: "Événement réalisé",
};

/** Origine métier autorisée (jamais de motif ni de décideur). */
export function karmaOriginLabel(entry: Pick<KarmaEntry, "origin" | "reason" | "operation">): string {
  let label = ORIGIN_LABELS[entry.origin];
  if (entry.origin === "missed_commitment")
    label =
      entry.reason === "no_show"
        ? "Absence non justifiée"
        : entry.reason === "late_withdrawal"
          ? "Désistement tardif retenu"
          : "Engagement non tenu";
  label ??= "Mouvement de karma";
  return entry.operation === "revoke" ? `Correction : ${label.toLowerCase()}` : label;
}

/** Montant signé lisible (« +10 », « −15 », « 0 »). */
export function signed(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${Math.abs(value)}`;
  return "0";
}

// ── Évaluations ────────────────────────────────────────────────────────────────────────

/** Note moyenne affichée ; jamais 0/5 sans avis (libellé « Pas encore évalué(e) »). */
export function formatScore(value: number | null | undefined, empty = "Pas encore évalué"): string {
  if (value === null || value === undefined) return empty;
  return `${value.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/5`;
}

/** Mois de publication d'un avis public (« AAAA-MM » → « novembre 2026 »), sans jour. */
export function formatMonth(month: string | null): string {
  const match = month?.match(/^(\d{4})-(\d{2})$/);
  if (!match) return "";
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15)).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Karma associatif « démontré » : au moins un événement réalisé. Sinon le capital de départ
 * n'est pas présenté comme une fiabilité acquise.
 */
export const karmaDemonstrated = (stats: { realizedEvents: number }) => stats.realizedEvents > 0;

/** Message d'un dépôt impossible ou terminé, d'après l'état de l'API (jamais deviné). */
export const SUBMIT_STATE_MESSAGES: Record<string, string> = {
  expired: "Délai d'évaluation dépassé.",
  own_organization: "Vous gérez cette association : vous ne pouvez pas l'évaluer.",
  self: "Vous ne pouvez pas évaluer votre propre participation.",
  not_eligible: "Participation non retenue : aucune évaluation possible.",
  submitted: "Évaluation déposée, plus modifiable.",
  editable: "Évaluation déposée, modifiable jusqu'à sa révélation.",
  can_submit: "Évaluation à déposer.",
};

/** Libellé d'un état de dépôt (état inconnu : message neutre, jamais d'hypothèse). */
export const submitStateMessage = (state: string) => SUBMIT_STATE_MESSAGES[state] ?? "Aucune évaluation possible.";

/** Participations où le bénévole peut encore déposer son avis (état fourni par l'API). */
export const reviewsToDo = (items: ReviewWindowItem[]) => items.filter((i) => i.canSubmit);

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "En attente de révélation",
  published: "Publiée",
  hidden: "Masquée par la modération",
  invalidated: "Participation non retenue",
};

export const REPORT_REASONS: { value: string; label: string }[] = [
  { value: "inaccurate", label: "Contenu inexact" },
  { value: "abusive", label: "Propos abusifs ou injurieux" },
  { value: "personal_data", label: "Données personnelles" },
  { value: "discriminatory", label: "Propos discriminatoires" },
  { value: "other", label: "Autre motif" },
];

export const REPORT_STATUS_LABELS: Record<string, string> = {
  open: "En cours d'examen",
  rejected: "Rejeté",
  upheld: "Retenu : contenu masqué",
};

// ── Organisateur : repères d'un candidat (lot 6d.3) ─────────────────────────────────

/** Badge de la catégorie de la mission (identifiant stable `refKey`), mis en avant. */
export function isMissionBadge(b: { family: string; refKey: string | null }, categories: string[]): boolean {
  return b.family === "volunteer_category" && b.refKey !== null && categories.includes(b.refKey);
}

/** Repères affichés tels quels : badges de la mission d'abord, jamais de tri des candidats. */
export function orderHighlights<B extends { family: string; refKey: string | null; threshold: number }>(
  badges: B[],
  categories: string[],
): B[] {
  return [...badges].sort(
    (a, b) => Number(isMissionBadge(b, categories)) - Number(isMissionBadge(a, categories)) || b.threshold - a.threshold,
  );
}

/** « 3 événements réalisés » ; nouveau bénévole : libellé neutre, jamais disqualifiant. */
export function experienceLabel(realizedEvents: number): string {
  if (realizedEvents <= 0) return "Première participation possible";
  return `${realizedEvents.toLocaleString("fr-FR")} événement${realizedEvents > 1 ? "s" : ""} réalisé${realizedEvents > 1 ? "s" : ""}`;
}

/** Note moyenne compacte avec le nombre d'avis (« 4,3/5 · 3 avis ») ; sans avis : neutre. */
export function reviewsLabel(summary: { count: number; overall: number | null } | null): string {
  if (!summary || summary.count === 0 || summary.overall === null) return "Pas encore évalué";
  return `${formatScore(summary.overall)} · ${summary.count.toLocaleString("fr-FR")} avis`;
}

export type ReviewTodoState = "to_do" | "done" | "expired";

export const REVIEW_TODO_LABELS: Record<ReviewTodoState, string> = {
  to_do: "À faire",
  done: "Terminées",
  expired: "Délai dépassé",
};

// ── Notifications ──────────────────────────────────────────────────────────────────────

/**
 * Destination d'une notification. Les notifications créées avant le lot 6d.1 pointaient vers
 * `/mes-candidatures` (évaluations) ou `/profile-benevole` (badges) : redirigées vers la section
 * de « Mon engagement » ; celles d'équipe avant le 6d.2 vers `/club/:id` : redirigées vers la
 * section « Réputation et récompenses » de la gestion. Les autres liens sont inchangés (la page
 * ouverte revérifie les droits).
 */
export function notificationTarget(kind: string, link: string): string {
  if (kind === "badge_awarded" && link === "/profile-benevole") return "/mon-engagement/badges";
  if (kind.startsWith("review_") && link === "/mes-candidatures") return "/mon-engagement/evaluations";
  // Avant le lot 6d.2, les notifications d'équipe pointaient vers la fiche publique
  const club = link.match(/^\/club\/(\d+)$/);
  if (club && kind === "badge_awarded") return `/club/${club[1]}/gestion/reputation/badges`;
  if (club && kind.startsWith("review_")) return `/club/${club[1]}/gestion/reputation/avis`;
  return link;
}
