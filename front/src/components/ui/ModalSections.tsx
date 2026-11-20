import type { ReactNode } from "react";
import { X } from "lucide-react";

/** En-tête d'une modale `flush` : titre (id pour aria-labelledby), sous-titre, bouton fermer. */
export const ModalHeader = ({
  titleId,
  title,
  subtitle,
  onClose,
}: {
  titleId: string;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
}) => (
  <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-line shrink-0">
    <div className="min-w-0">
      <h2 id={titleId} className="text-lg font-semibold text-ink">
        {title}
      </h2>
      {subtitle && <p className="text-xs text-ink-subtle mt-0.5 truncate">{subtitle}</p>}
    </div>
    <button
      type="button"
      onClick={onClose}
      aria-label="Fermer"
      className="p-1.5 -m-1 rounded-lg text-ink-subtle hover:text-ink hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <X className="w-5 h-5" aria-hidden="true" />
    </button>
  </div>
);

/**
 * Corps défilant d'une modale `flush`. `min-h-0` : enfant flex autorisé à rétrécir sous la hauteur de
 * son contenu, sinon il déborde sous le pied (au lieu de défiler) quand la modale atteint sa hauteur max.
 */
export const ModalBody = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`min-h-0 overflow-y-auto flex-1 px-5 sm:px-6 py-5 ${className}`}>{children}</div>
);

/** Pied d'une modale `flush` (actions). */
export const ModalFooter = ({ children }: { children: ReactNode }) => (
  <div className="flex gap-2 px-5 sm:px-6 py-4 border-t border-line shrink-0">{children}</div>
);
