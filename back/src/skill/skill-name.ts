/** Nom affiché : espaces superflus retirés, casse saisie conservée. */
export const cleanSkillName = (name: string) =>
  name.trim().replace(/\s+/g, ' ');

/**
 * Clé anti-doublons du catalogue : minuscules, sans accents, ponctuation et espaces réduits.
 * « Premiers-Secours », « premiers secours » et « Premiers  secours » ont la même clé.
 */
export const normalizeSkillName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim()
    .slice(0, 100);
