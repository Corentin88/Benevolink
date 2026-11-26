import type { HomeShortcuts } from "../interfaces/Discovery";

export interface DashboardToDo {
  key: "offers" | "reconfirmations" | "reviews" | "notifications" | "applications";
  label: string;
  count: number;
  to: string;
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/**
 * Actions en attente du bénévole, par urgence : propositions de place (délai court), changements
 * d'horaires, évaluations, notifications non lues, puis candidatures en cours (suivi, sans action).
 * Seuls les compteurs non nuls sont retenus ; chiffres issus de l'API (accueil, notifications).
 */
export function volunteerToDo(shortcuts: HomeShortcuts | null, unreadNotifications: number): DashboardToDo[] {
  const s = shortcuts;
  const items: DashboardToDo[] = [
    { key: "offers", count: s?.offers ?? 0, label: plural(s?.offers ?? 0, "proposition de place", "propositions de place"), to: "/mes-candidatures" },
    {
      key: "reconfirmations",
      count: s?.reconfirmations ?? 0,
      label: plural(s?.reconfirmations ?? 0, "changement d'horaire à confirmer", "changements d'horaires à confirmer"),
      to: "/mes-reconfirmations",
    },
    { key: "reviews", count: s?.reviewsToDo ?? 0, label: plural(s?.reviewsToDo ?? 0, "évaluation à faire", "évaluations à faire"), to: "/mon-engagement/evaluations" },
    {
      key: "notifications",
      count: unreadNotifications,
      label: plural(unreadNotifications, "notification non lue", "notifications non lues"),
      to: "/mes-notifications",
    },
    {
      key: "applications",
      count: s?.myApplications ?? 0,
      label: plural(s?.myApplications ?? 0, "candidature en cours", "candidatures en cours"),
      to: "/mes-candidatures",
    },
  ];
  return items.filter((i) => i.count > 0);
}
