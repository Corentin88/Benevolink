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
