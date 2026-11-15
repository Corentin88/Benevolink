/**
 * PaginationButtons — boutons de pagination numérotés (Design System).
 *
 * Exemple avec le hook usePagination :
 *   const { page, setPage, totalPages } = usePagination(items, 5);
 *   <PaginationButtons page={page} totalPages={totalPages} onPageChange={setPage} />
 */

interface PaginationButtonsProps {
  page: number; // page actuellement affichée
  totalPages: number; // nombre total de pages
  onPageChange: (page: number) => void; // appelé quand on clique sur un numéro
}

const PaginationButtons = ({ page, totalPages, onPageChange }: PaginationButtonsProps) => {
  // Si une seule page, inutile d'afficher la pagination
  if (totalPages <= 1) return null;

  return (
    <nav aria-label="Pagination" className="mt-4">
      <ul className="flex items-center justify-center gap-1.5 flex-wrap">
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
          <li key={p}>
            <button
              type="button"
              onClick={() => onPageChange(p)}
              aria-current={p === page ? "page" : undefined}
              aria-label={`Page ${p}`}
              className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                p === page
                  ? "bg-brand-600 text-white"
                  : "bg-surface border border-line-strong text-ink-muted hover:border-gray-400 hover:text-ink"
              }`}
            >
              {p}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export default PaginationButtons;
