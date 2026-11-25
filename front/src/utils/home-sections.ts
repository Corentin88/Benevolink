import type { HomeSection } from "../interfaces/Discovery";

/** Au plus ce nombre de cartes : section en grille plutôt qu'en carrousel (pas d'espace vide). */
export const COMPACT_MAX = 2;

export type SectionBlock<S = HomeSection> = { compact: false; section: S } | { compact: true; sections: S[] };

/**
 * Accueil : regroupe, dans l'ordre, les sections consécutives peu remplies (côte à côte sur grand
 * écran, empilées sur mobile). Aucune carte dupliquée ; sections vides ignorées.
 */
export function homeBlocks<S extends Pick<HomeSection, "items">>(sections: S[]): SectionBlock<S>[] {
  const blocks: SectionBlock<S>[] = [];
  for (const section of sections) {
    if (section.items.length === 0) continue;
    if (section.items.length > COMPACT_MAX) {
      blocks.push({ compact: false, section });
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (last?.compact) last.sections.push(section);
    else blocks.push({ compact: true, sections: [section] });
  }
  return blocks;
}
