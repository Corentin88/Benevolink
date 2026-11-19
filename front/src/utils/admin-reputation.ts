// Libellés et règles d'affichage de l'administration de la réputation (lot 6d.4).
// Aucune règle métier : les ensembles autorisés viennent de l'API (`/admin/reputation/settings`).
import type { BadgeFamily } from "../interfaces/Engagement";

export const FAMILY_LABELS: Record<BadgeFamily, string> = {
  volunteer_general: "Bénévole · général",
  volunteer_category: "Bénévole · catégorie de mission",
  volunteer_domain: "Bénévole · domaine",
  organization_general: "Association · général",
  organization_domain: "Association · domaine",
  organization_mobilization: "Association · mobilisation",
};
const CRITERION_LABELS: Record<string, string> = {
  events: "Événements avec participation validée",
  late_replacements: "Remplacements de dernière minute",
  distinct_categories: "Catégories de mission différentes",
  distinct_domains: "Domaines différents",
  distinct_organizations: "Associations différentes",
  category_events: "Événements dans la catégorie",
  domain_events: "Événements dans le domaine",
  realized_events: "Événements réalisés",
  domain_realized_events: "Événements réalisés dans le domaine",
  distinct_volunteers: "Bénévoles différents mobilisés",
};

/** Libellé d'un critère (critère inconnu : identifiant brut, jamais masqué). */
export const criterionLabel = (criterion: string) => CRITERION_LABELS[criterion] ?? criterion;

/** Conditions d'un badge en une ligne (« Bénévole · catégorie de mission · … ≥ 3 · Sécurité »). */
export function badgeConditionText(b: {
  family: BadgeFamily;
  criterion: string;
  threshold: number;
  refKey: string | null;
  refLabel?: string | null;
}): string {
  const ref = b.refKey ? ` · ${b.refLabel ?? b.refKey}` : "";
  return `${FAMILY_LABELS[b.family] ?? b.family} · ${criterionLabel(b.criterion)} ≥ ${b.threshold}${ref}`;
}
