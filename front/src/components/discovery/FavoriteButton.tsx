import type { MouseEvent } from "react";
import { Heart } from "lucide-react";
import { useFavoriteToggle, type FavoriteKind } from "../../services/hooks/use-favorites";

interface FavoriteButtonProps {
  kind: Exclude<FavoriteKind, "organization">;
  id: number;
  /** Valeur de l'API (avant chargement des identifiants) */
  initial?: boolean;
  /** Nom de l'élément, pour le libellé accessible */
  name: string;
  className?: string;
}

/**
 * Cœur favori indépendant (jamais imbriqué dans un lien) : aria-pressed, mise à jour optimiste.
 * Visiteur : redirection vers la connexion.
 */
const FavoriteButton = ({ kind, id, initial = false, name, className = "" }: FavoriteButtonProps) => {
  const { active, toggle, pending } = useFavoriteToggle(kind, id, initial);
  const noun = kind === "event" ? "l'événement" : "la mission";
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={active ? `Retirer ${noun} « ${name} » des favoris` : `Ajouter ${noun} « ${name} » aux favoris`}
      disabled={pending}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
      data-cy="favorite-button"
      className={`ds-motion relative z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 shadow-sm ring-1 ring-black/5 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-70 ${className}`}
    >
      <Heart
        className={`h-[18px] w-[18px] ${active ? "fill-red-500 text-red-500" : "text-ink-muted"}`}
        aria-hidden="true"
      />
    </button>
  );
};

export default FavoriteButton;
