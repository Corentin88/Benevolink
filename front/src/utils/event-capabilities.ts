// Capacités du compte sur un événement (`GET /event/:id` → `capabilities`). Confort d'affichage
// uniquement : chaque action est revérifiée par l'API. Sans le champ (anciennes réponses), l'appartenance
// à l'association (`canManage`) vaut toutes les capacités de membre.
import type { EventCapability } from "../interfaces/Chat";

interface CapabilityHolder {
  canManage?: boolean;
  capabilities?: EventCapability[];
}

export const hasCapability = (event: CapabilityHolder | null | undefined, capability: EventCapability): boolean =>
  !!event && (event.capabilities ? event.capabilities.includes(capability) : !!event.canManage);

const MANAGEMENT_CAPABILITIES: EventCapability[] = ["tasks", "applications", "attendance", "reviews"];

/** Panneau de gestion : membre de l'association, ou délégué avec au moins une capacité de gestion. */
export const canSeeManagement = (event: CapabilityHolder | null | undefined): boolean =>
  !!event && (!!event.canManage || MANAGEMENT_CAPABILITIES.some((c) => hasCapability(event, c)));

/** Garde d'une page de gestion (lot 7j) : « allowed » seulement si la capacité est connue ; jamais d'appel de gestion sans elle. */
export const capabilityAccess = (
  event: CapabilityHolder | null | undefined,
  capability: EventCapability,
): "unknown" | "allowed" | "denied" => (!event ? "unknown" : hasCapability(event, capability) ? "allowed" : "denied");

export type EventManageKey = "view" | "edit" | "tasks" | "applications" | "attendance" | "reviews" | "chat";

/**
 * Liens de la navigation de gestion d'un événement : mêmes conditions que le panneau de la fiche
 * (capacité + état de l'événement). Aucun lien de gestion sans capacité connue.
 */
export function eventManageLinks(
  event: CapabilityHolder & { id: number; status: string },
  roomId: number | null,
): { key: EventManageKey; label: string; to: string }[] {
  if (!canSeeManagement(event)) return [];
  const can = (c: EventCapability) => hasCapability(event, c);
  const s = event.status;
  const active = s === "published" || s === "in_progress";
  const id = event.id;
  const links: { key: EventManageKey; label: string; to: string }[] = [{ key: "view", label: "Fiche", to: `/event/${id}` }];
  if (can("edit") && (s === "draft" || active)) links.push({ key: "edit", label: "Modifier", to: `/event/${id}/edit` });
  if (can("tasks")) links.push({ key: "tasks", label: "Tâches et créneaux", to: `/event/${id}/taches` });
  if (can("applications") && s !== "draft") links.push({ key: "applications", label: "Candidatures", to: `/event/${id}/candidatures` });
  if (can("attendance") && (s === "in_progress" || s === "end" || s === "cancelled"))
    links.push({ key: "attendance", label: "Participations", to: `/event/${id}/presences` });
  if (can("reviews") && s === "end") links.push({ key: "reviews", label: "Évaluations", to: `/feedback/${id}` });
  if (roomId !== null) links.push({ key: "chat", label: "Conversation", to: `/mes-conversations/${roomId}` });
  return links;
}
