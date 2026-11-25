import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface CarouselProps {
  title: string;
  items: { id: string | number; node: ReactNode }[];
  /** Lien « Voir tout » (ex. /recherche?…) */
  seeAllTo?: string | null;
  /** Largeur d'un élément (classes Tailwind) */
  itemClassName?: string;
  headingLevel?: "h2" | "h3";
  /** « grid » : peu d'éléments, grille sans défilement ni flèches (accueil, sections peu remplies) */
  layout?: "scroll" | "grid";
}

/**
 * Carrousel horizontal : défilement natif avec accroche (scroll-snap), glissement tactile natif,
 * flèches visibles seulement avec une souris, AUCUN défilement automatique. Section vide : rien.
 */
const Carousel = ({
  title,
  items,
  seeAllTo,
  itemClassName = "w-[78%] sm:w-72",
  headingLevel: Heading = "h2",
  layout = "scroll",
}: CarouselProps) => {
  const headingId = useId();
  const scroller = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, items.length]);

  if (items.length === 0) return null;

  const scrollBy = (direction: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" });
  };

  const arrow =
    "absolute top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-card transition-opacity hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:flex";

  return (
    <section aria-labelledby={headingId} className="min-w-0" data-cy="carousel">
      <div className="mb-3 flex items-end justify-between gap-3">
        <Heading id={headingId} className="text-lg font-semibold text-ink sm:text-xl">
          {title}
        </Heading>
        {seeAllTo && (
          <Link
            to={seeAllTo}
            data-cy="carousel-see-all"
            className="shrink-0 rounded text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Voir tout<span className="sr-only"> : {title}</span>
          </Link>
        )}
      </div>
      {layout === "grid" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0 [&>*]:w-full">
              {item.node}
            </li>
          ))}
        </ul>
      ) : (
        <div className="relative">
          <button type="button" aria-label={`${title} : éléments précédents`} disabled={edges.start} onClick={() => scrollBy(-1)} className={`${arrow} -left-3`}>
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <ul
            ref={scroller}
            onScroll={measure}
            className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:-mx-0 sm:px-0 [scrollbar-width:thin]"
          >
            {items.map((item) => (
              <li key={item.id} className={`${itemClassName} flex shrink-0 snap-start [&>*]:w-full`}>
                {item.node}
              </li>
            ))}
          </ul>
          <button type="button" aria-label={`${title} : éléments suivants`} disabled={edges.end} onClick={() => scrollBy(1)} className={`${arrow} -right-3`}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
};

export default Carousel;
