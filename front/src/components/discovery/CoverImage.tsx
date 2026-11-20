import { CalendarDays, Dumbbell, GraduationCap, HeartHandshake, Leaf, Music, PawPrint, Palette, Utensils, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { CardImage } from "../../interfaces/Discovery";
import { mediaSrcSet, mediaUrl } from "../../services/api/Discovery.api";

/** Illustration par défaut selon le type d'événement (icône locale, aucune image distante). */
function iconFor(type: string | undefined): ReactNode {
  const t = (type ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const cls = "h-10 w-10";
  if (/sport|course|rando/.test(t)) return <Dumbbell className={cls} aria-hidden="true" />;
  if (/cultur|musi|festival|spectacle|concert/.test(t)) return <Music className={cls} aria-hidden="true" />;
  if (/art|expo|creat/.test(t)) return <Palette className={cls} aria-hidden="true" />;
  if (/environ|nature|ecolog|jardin/.test(t)) return <Leaf className={cls} aria-hidden="true" />;
  if (/animal/.test(t)) return <PawPrint className={cls} aria-hidden="true" />;
  if (/educ|ecole|jeun|formation/.test(t)) return <GraduationCap className={cls} aria-hidden="true" />;
  if (/repas|aliment|cuisine|restau/.test(t)) return <Utensils className={cls} aria-hidden="true" />;
  if (/caritat|social|solidar|humanit|sante/.test(t)) return <HeartHandshake className={cls} aria-hidden="true" />;
  if (/communaut|quartier|famille/.test(t)) return <Users className={cls} aria-hidden="true" />;
  return <CalendarDays className={cls} aria-hidden="true" />;
}

interface CoverImageProps {
  image: CardImage | null | undefined;
  types?: string[];
  /** Texte alternatif ; vide = image décorative (le titre de la carte suffit) */
  fallbackAlt?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
}

/** Couverture : variantes serveur (srcset), ancienne URL, sinon illustration par défaut. */
const CoverImage = ({ image, types, fallbackAlt = "", sizes = "(min-width: 1024px) 320px, 90vw", priority = false, className = "" }: CoverImageProps) => {
  const alt = image?.alt?.trim() || fallbackAlt;
  if (image?.mediaId) {
    return (
      <img
        src={mediaUrl(image.mediaId, 800)}
        srcSet={mediaSrcSet(image.mediaId, [400, 800, 1600])}
        sizes={sizes}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }
  if (image?.url) {
    return <img src={image.url} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" className={`h-full w-full object-cover ${className}`} />;
  }
  return (
    <div className={`flex h-full w-full items-center justify-center bg-brand-50 text-brand-600 ${className}`} {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}>
      {iconFor(types?.[0])}
    </div>
  );
};

export default CoverImage;
