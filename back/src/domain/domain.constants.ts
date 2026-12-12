/**
 * Domaine attribué par défaut à une association sans domaine. Garanti par la migration
 * 20261116170000_default_domain ; ne peut être ni supprimé ni renommé (DomainService).
 */
export const DEFAULT_DOMAIN_NAME = 'Autre';

export const isDefaultDomain = (name: string) =>
  name.trim().toLowerCase() === DEFAULT_DOMAIN_NAME.toLowerCase();
