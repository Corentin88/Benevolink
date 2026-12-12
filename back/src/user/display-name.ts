/** Nom affiché d'un compte : « Compte supprimé » s'il est anonymisé, sinon prénom et nom. */
export function displayName(user: {
  id: number;
  deleted_at: Date | null;
  profil: { first_name: string; last_name: string }[];
}) {
  if (user.deleted_at) return 'Compte supprimé';
  const p = user.profil[0];
  return p ? `${p.first_name} ${p.last_name}`.trim() : `Bénévole n°${user.id}`;
}
