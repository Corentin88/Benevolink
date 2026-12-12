import { isAxiosError } from "axios";

/**
 * Message lisible d'une erreur d'API : `response.data.message` (NestJS, éventuellement
 * un tableau de messages de validation), sinon le message d'erreur, sinon `fallback`.
 */
export function getApiErrorMessage(error: unknown, fallback = "Une erreur est survenue. Réessayez."): string {
  if (isAxiosError(error)) {
    const message = (error.response?.data as { message?: unknown } | undefined)?.message;
    if (Array.isArray(message) && message.length > 0) return message.join(" ");
    if (typeof message === "string" && message.trim()) return message;
    if (!error.response) return "Le serveur est injoignable. Vérifiez votre connexion.";
    return fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** Code HTTP d'une erreur d'API (undefined si ce n'est pas une réponse du serveur). */
export function getApiErrorStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Corps brut de la réponse d'erreur (ex. liste d'événements bloquants d'un 409). */
export function getApiErrorData<T>(error: unknown): T | undefined {
  return isAxiosError(error) ? (error.response?.data as T | undefined) : undefined;
}

/** Code métier d'une erreur d'API (`response.data.code`, ex. EMAIL_NOT_VERIFIED). */
export function getApiErrorCode(error: unknown): string | undefined {
  const code = getApiErrorData<{ code?: unknown }>(error)?.code;
  return typeof code === "string" ? code : undefined;
}

/** 403 renvoyé par l'API quand l'action exige une adresse e-mail vérifiée. */
export function isEmailNotVerifiedError(error: unknown): boolean {
  return getApiErrorStatus(error) === 403 && getApiErrorCode(error) === "EMAIL_NOT_VERIFIED";
}

/**
 * Une erreur sur une requête `responseType: "blob"` porte son corps JSON dans un Blob : on le
 * décode pour que `getApiErrorMessage` / `getApiErrorCode` fonctionnent, puis on relance l'erreur.
 */
export async function unwrapBlobError(error: unknown): Promise<never> {
  if (isAxiosError(error) && error.response?.data instanceof Blob) {
    try {
      error.response.data = JSON.parse(await error.response.data.text());
    } catch {
      error.response.data = {};
    }
  }
  throw error;
}
