import * as argon2 from 'argon2';

/**
 * Hachage des secrets (mots de passe, refresh tokens). Paramètres argon2 par défaut de la
 * bibliothèque, inchangés : les empreintes existantes restent vérifiables. Fonctions sans état,
 * partagées par AuthService, UserService et AccountSecurityService sans dépendance entre modules.
 */
export function hashSecret(secret: string): Promise<string> {
  return argon2.hash(secret);
}

export function verifySecret(hashed: string, secret: string): Promise<boolean> {
  return argon2.verify(hashed, secret);
}
