import { useCallback, useEffect, useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Modal from "../ui/Modal";
import { ModalBody, ModalHeader } from "../ui/ModalSections";
import type { EventMedia } from "../../interfaces/Discovery";
import { mediaSrcSet, mediaUrl } from "../../services/api/Discovery.api";

const img = (m: EventMedia, width: 400 | 800 | 1600 | 2560) => mediaUrl(m.id, width);

/** Galerie de la fiche : couverture, vignettes, agrandissement plein écran navigable au clavier (← / →). */
const EventGallery = ({ media, name }: { media: EventMedia[]; name: string }) => {
  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState(false);
  const titleId = useId();
  const count = media.length;
  const go = useCallback((delta: number) => setCurrent((i) => (i + delta + count) % count), [count]);

  useEffect(() => {
    if (!zoom || count < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoom, count, go]);

  if (count === 0) return null;
  const active = media[Math.min(current, count - 1)];
  const alt = (m: EventMedia, i: number) => m.alt?.trim() || `${name} : photo ${i + 1} sur ${count}`;

  return (
    <div className="flex flex-col gap-2" data-cy="event-gallery">
      <button
        type="button"
        onClick={() => setZoom(true)}
        aria-label="Agrandir la photo"
        className="block h-48 w-full overflow-hidden bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:h-72"
      >
        <img src={img(active, 1600)} srcSet={mediaSrcSet(active.id, active.variants.length ? active.variants : [400, 800, 1600])} sizes="(min-width: 1024px) 1024px, 100vw" alt={alt(active, current)} className="h-full w-full object-cover" />
      </button>
      {count > 1 && (
        <ul className="flex gap-2 overflow-x-auto px-3 pb-2 sm:px-6" aria-label="Photos de l'événement">
          {media.map((m, i) => (
            <li key={m.id} className="shrink-0">
              <button
                type="button"
                aria-label={`Afficher la photo ${i + 1} sur ${count}`}
                aria-current={i === current}
                onClick={() => setCurrent(i)}
                className={`block h-14 w-20 overflow-hidden rounded-lg border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${i === current ? "border-brand-600" : "border-transparent"}`}
              >
                <img src={img(m, 400)} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {zoom && (
        <Modal isOpen onClose={() => setZoom(false)} labelledBy={titleId} size="xl" flush className="!max-w-5xl">
          <ModalHeader titleId={titleId} title={name} subtitle={`Photo ${current + 1} sur ${count}`} onClose={() => setZoom(false)} />
          <ModalBody className="relative flex items-center justify-center bg-black/90 !p-0">
            <img src={img(active, 2560)} srcSet={mediaSrcSet(active.id, [800, 1600, 2560])} sizes="100vw" alt={alt(active, current)} className="max-h-[70dvh] w-full object-contain" />
            {count > 1 && (
              <>
                <button type="button" aria-label="Photo précédente" onClick={() => go(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Photo suivante" onClick={() => go(1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}
          </ModalBody>
        </Modal>
      )}
    </div>
  );
};

export default EventGallery;
