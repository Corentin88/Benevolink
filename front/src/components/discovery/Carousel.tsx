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
  /** Titre lu par les lecteurs d'écran seulement (onglet visible au-dessus) */
  titleHidden?: boolean;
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
  titleHidden = false,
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
    "absolute top-[42%] z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/95 text-brand-700 shadow-card-hover backdrop-blur transition-opacity hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:flex";

  return (
    <section aria-labelledby={headingId} className="min-w-0" data-cy="carousel">
      <div className={`flex items-end gap-3 ${titleHidden ? (seeAllTo ? "mb-2 justify-end" : "") : "mb-3 justify-between"}`}>
        <Heading id={headingId} className={titleHidden ? "sr-only" : "text-lg font-semibold tracking-tight text-ink sm:text-xl"}>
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
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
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
            className={`-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 pt-1 sm:-mx-0 sm:scroll-px-0 sm:px-0 [scrollbar-width:thin] ${
              edges.end ? "" : "sm:[mask-image:linear-gradient(to_right,black_92%,transparent)]"
            }`}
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
