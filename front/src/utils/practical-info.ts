/** Informations pratiques facultatives (lot 8) : nettoyage et lecture. Fonctions pures. */
import type { PracticalInfo } from "../interfaces/Discovery.ts";

export const PRACTICAL_FLAGS = ["meal", "drinks", "parking", "accessible", "training", "equipment", "transport", "expenses"] as const;

export const PRACTICAL_FLAG_LABELS: Record<(typeof PRACTICAL_FLAGS)[number], string> = {
  meal: "Repas fourni",
  drinks: "Boissons fournies",
  parking: "Parking disponible",
  accessible: "Accessible aux personnes à mobilité réduite",
  training: "Formation assurée",
  equipment: "Matériel fourni",
  transport: "Transport organisé",
  expenses: "Frais remboursés",
};

/** Ne garde que les informations renseignées ; null si rien (rien n'est obligatoire). */
export function cleanPracticalInfo(info: PracticalInfo | null | undefined): PracticalInfo | null {
  if (!info) return null;
  const out: PracticalInfo = {};
  for (const key of PRACTICAL_FLAGS) if (info[key] === true) out[key] = true;
  const dress = info.dressCode?.trim();
  if (dress) out.dressCode = dress.slice(0, 120);
  if (typeof info.minAge === "number" && Number.isInteger(info.minAge) && info.minAge > 0 && info.minAge <= 99) out.minAge = info.minAge;
  return Object.keys(out).length > 0 ? out : null;
}

export function hasPracticalInfo(info: PracticalInfo | null | undefined): boolean {
  return cleanPracticalInfo(info) !== null;
}
