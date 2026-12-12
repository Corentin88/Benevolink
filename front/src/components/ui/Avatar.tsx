import { useState } from "react";
import { avatarSrc } from "../../utils/api-image";
import { initials, isExternalImage } from "../../utils/image-src";

const SIZES = {
  xs: "w-7 h-7 text-[11px]",
  sm: "w-8 h-8 text-xs",
  md: "w-10 h-10 text-sm",
  lg: "w-14 h-14 text-base",
  xl: "w-20 h-20 text-2xl",
} as const;

interface AvatarProps {
  /** Valeur brute reçue de l'API (`profil_picture`, `photo`, `picture`) ou aperçu local (blob:). */
  src?: string | null;
  first?: string | null;
  last?: string | null;
  size?: keyof typeof SIZES;
  /** Nom lu par les lecteurs d'écran ; sans valeur, l'avatar est décoratif. */
  label?: string;
  className?: string;
}

/**
 * Photo de profil ou avatar par défaut LOCAL (initiales, aucune ressource externe).
 * Repli sur les initiales si l'image ne se charge pas ; les images externes historiques
 * sont chargées sans référent et en différé.
 */
const Avatar = ({ src, first, last, size = "md", label, className = "" }: AvatarProps) => {
  const [failed, setFailed] = useState<string | null>(null);
  const url = src?.startsWith("blob:") ? src : avatarSrc(src);
  const showImage = url !== null && failed !== url;
  const base = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-100 font-semibold text-brand-700 ${SIZES[size]} ${className}`;
  const a11y = label ? ({ role: "img", "aria-label": label } as const) : ({ "aria-hidden": true } as const);
  return (
    <span className={base} {...a11y}>
      {showImage ? (
        <img
          src={url}
          alt=""
          className="h-full w-full object-cover"
          {...(isExternalImage(url) ? { referrerPolicy: "no-referrer" as const, loading: "lazy" as const } : { loading: "lazy" as const })}
          onError={() => setFailed(url)}
        />
      ) : (
        initials(first, last)
      )}
    </span>
  );
};

export default Avatar;
