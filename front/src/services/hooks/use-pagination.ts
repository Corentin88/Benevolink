import { useState } from "react";

/**
 * usePagination — hook réutilisable pour paginer n'importe quel tableau.
 *
 * Pourquoi ce hook existe ?
 * Dans UserPanel.tsx, le même bloc de code était copié-collé 3 fois
 * (une fois pour les événements, une pour les feedbacks, une pour les orgas).
 * Ce hook centralise cette logique en un seul endroit.
 *
 * Exemple d'utilisation :
 *   const { page, setPage, totalPages, paginatedItems } =
 *     usePagination(user.task_assign, 5);
 *
 * @param items - Le tableau complet à paginer (peut être undefined)
 * @param itemsPerPage - Nombre d'éléments par page (défaut : 5)
 */
export function usePagination<T>(items: T[] = [], itemsPerPage = 5) {
  const [page, setPage] = useState(1);
  const [prevLength, setPrevLength] = useState(items.length);

  // Quand les items changent (ex: on sélectionne un autre utilisateur),
  // on revient automatiquement à la page 1 pour éviter d'être sur une
  // page qui n'existe plus (ajustement pendant le rendu, sans effet).
  if (items.length !== prevLength) {
    setPrevLength(items.length);
    setPage(1);
  }

  // Math.max(1, ...) garantit qu'on a au moins 1 page même si le tableau est vide,
  // ce qui évite d'afficher "page 1 sur 0".
  const totalPages = Math.max(1, Math.ceil(items.length / itemsPerPage));

  // slice(start, end) extrait uniquement les éléments de la page courante.
  // Exemple page 2 avec 5 items/page : slice(5, 10)
  const paginatedItems = items.slice(
    (page - 1) * itemsPerPage,
    page * itemsPerPage,
  );

  return { page, setPage, totalPages, paginatedItems };
}
