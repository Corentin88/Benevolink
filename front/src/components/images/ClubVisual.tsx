import { Building2 } from "lucide-react";
import type { Club } from "../../interfaces/Club";
import { imageSrcSet, imageUrl } from "../../utils/api-image";
import { pickVariant } from "../../utils/image-src";
import type { PublicImage } from "../../interfaces/ImageAsset";

type ClubImages = Pick<Club, "name" | "logo" | "cover" | "medias">;

const srcFor = (image: PublicImage, max: number) => imageUrl(image.src, pickVariant(image.variants, max));

/**
 * Visuel d'une association : couverture téléversée, sinon logo, sinon ancienne image par URL
 * (sans référent, en différé), sinon visuel neutre local. Remplit le conteneur parent.
 */
const ClubVisual = ({ club, variant }: { club: ClubImages; variant: "card" | "banner" }) => {
  const legacy = club.medias?.[0];
  const banner = variant === "banner";
  const sizes = banner ? "(min-width: 1024px) 1024px, 100vw" : "(min-width: 1024px) 380px, (min-width: 640px) 45vw, 100vw";
  const lazy = banner ? undefined : ("lazy" as const);
  const frame = banner ? "w-full max-h-96 object-cover" : "ds-motion w-full h-full object-cover transition-transform duration-300 group-hover:scale-105";

  if (club.cover) {
    return (
      <div className="relative w-full">
        <img
          src={srcFor(club.cover, banner ? 1600 : 800)}
          srcSet={imageSrcSet(club.cover.src, club.cover.variants)}
          sizes={sizes}
          alt={banner ? `Visuel de l'association ${club.name}` : ""}
          loading={lazy}
          className={frame}
        />
        {banner && club.logo && (
          <img
            src={srcFor(club.logo, 400)}
            alt={`Logo de ${club.name}`}
            className="absolute bottom-3 left-3 h-16 w-16 rounded-xl border-2 border-white bg-white object-cover shadow-card sm:h-20 sm:w-20"
          />
        )}
      </div>
    );
  }
  if (club.logo) {
    return (
      <img
        src={srcFor(club.logo, 800)}
        srcSet={imageSrcSet(club.logo.src, club.logo.variants)}
        sizes="(min-width: 640px) 320px, 100vw"
        alt={banner ? `Logo de ${club.name}` : ""}
        loading={lazy}
        className={banner ? "h-48 w-full object-contain p-4" : "h-full w-full object-contain p-4"}
      />
    );
  }
  if (legacy?.url) {
    return (
      <img
        src={legacy.url}
        alt={banner ? (legacy.title ? `${legacy.title} — ${club.name}` : `Visuel de l'association ${club.name}`) : ""}
        referrerPolicy="no-referrer"
        loading="lazy"
        className={frame}
      />
    );
  }
  return (
    <div className={`flex w-full items-center justify-center text-brand-600 ${banner ? "h-48" : "h-full"}`} aria-hidden="true">
      <Building2 className={banner ? "h-14 w-14" : "h-12 w-12"} />
    </div>
  );
};

export default ClubVisual;
