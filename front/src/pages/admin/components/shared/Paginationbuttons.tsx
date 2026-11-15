/**
 * PaginationButtons — affiche les boutons de pagination numérotés.
 *
 * Pourquoi ce composant existe ?
 * Dans UserPanel, le même bloc Array.from({ length: totalPages })
 * était copié-collé 3 fois. Ce composant le centralise.
 *
 * Exemple d'utilisation avec le hook usePagination :
 *   const { page, setPage, totalPages } = usePagination(items, 5);
 *   <PaginationButtons page={page} totalPages={totalPages} onPageChange={setPage} />
 */

interface PaginationButtonsProps {
  page: number;           // page actuellement affichée
  totalPages: number;     // nombre total de pages
  onPageChange: (page: number) => void; // appelé quand on clique sur un numéro
}

const PaginationButtons = ({ page, totalPages, onPageChange }: PaginationButtonsProps) => {
  // Si une seule page, inutile d'afficher la pagination
  if (totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
      {/* Array.from crée un tableau [1, 2, 3, ...totalPages] */}
      {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
        <button
          key={p}
          onClick={() => onPageChange(p)}
          className={`
            w-8 h-8 rounded text-sm font-medium transition
            ${p === page
              ? "bg-blue-600 text-white"         // page active : fond bleu
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"  // autres pages
            }
          `}
        >
          {p}
        </button>
      ))}
    </div>
  );
};

export default PaginationButtons;
