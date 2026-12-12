/**
 * Accueil : les sections calculées par l'API (`GET /discovery/home`) sont regroupées en trois
 * zones au lieu d'être empilées en carrousels :
 *  - « À découvrir » : onglets Pour vous / À proximité / Urgents / Récents / Prochainement ;
 *  - « Votre suivi » (compte connecté) : favoris, associations suivies, recherches, envies ;
 *  - « Explorer par thème » : types d'événement et catégories de mission en simples liens vers
 *    la recherche complète (aucune carte : évite les répétitions d'un carrousel à l'autre).
 * L'ordre et le choix des sections restent ceux de l'API (préférences de personnalisation).
 */

export type HomeGroup = "discover" | "personal" | "themes";

const DISCOVER: Record<string, string> = {
  recommended: "Pour vous",
  nearby: "À proximité",
  urgent: "Urgents",
  new: "Récents",
  upcoming: "Prochainement",
};

const PERSONAL: Record<string, string> = {
  favorites: "Favoris",
  followed: "Associations suivies",
  "saved-searches": "Vos recherches",
  "preferred-missions": "Missions souhaitées",
  skills: "Vos compétences",
  similar: "Dans la lignée de vos missions",
};

export function homeGroup(key: string): HomeGroup {
  if (key in DISCOVER) return "discover";
  if (key in PERSONAL) return "personal";
  return "themes";
}

/** Libellé court d'onglet ; titre de l'API à défaut. */
export function tabLabel(key: string, title: string): string {
  return DISCOVER[key] ?? PERSONAL[key] ?? title;
}

export interface HomeTab {
  key: string;
  label: string;
  title: string;
}

export interface HomeLayout {
  discover: HomeTab[];
  personal: HomeTab[];
  themes: { key: string; label: string; criteria: Record<string, string> }[];
}

/** Critères de recherche d'une section thématique (lien « Explorer par thème »). */
export function themeCriteria(key: string): Record<string, string> | null {
  if (key.startsWith("type:")) return { types: key.slice(5) };
  if (key.startsWith("category:"))
    return { mode: "missions", categories: key.slice(9), availability: "available" };
  return null;
}

/**
 * Répartit les sections NON VIDES (chargées ou annoncées en attente par l'API), dans leur ordre,
 * sans doublon de clé. `titles` = titres connus (sections chargées puis `availableSections`).
 */
export function homeLayout(keys: readonly string[], titles: ReadonlyMap<string, string>): HomeLayout {
  const layout: HomeLayout = { discover: [], personal: [], themes: [] };
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) continue;
    seen.add(key);
    const title = titles.get(key) ?? key;
    const group = homeGroup(key);
    if (group === "themes") {
      const criteria = themeCriteria(key);
      if (criteria) layout.themes.push({ key, label: title.replace(/^Missions : /, "Missions · ").replace(/^Événements /, ""), criteria });
      continue;
    }
    layout[group].push({ key, label: tabLabel(key, title), title });
  }
  return layout;
}
