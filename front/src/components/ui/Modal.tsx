import { useEffect, useId, useRef, type ReactNode } from "react";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Id de l'élément titre (aria-labelledby). Fourni par ConfirmDialog, sinon généré. */
  labelledBy?: string;
  /** Id de l'élément de description (aria-describedby) */
  describedBy?: string;
  /** Bloque la fermeture (overlay / Échap) pendant une action en cours */
  dismissible?: boolean;
  /** Largeur du panneau : md (confirmations), lg, xl (formulaires) */
  size?: "md" | "lg" | "xl";
  /** Sans padding : le contenu gère en-tête / corps défilant / pied (ModalHeader…) */
  flush?: boolean;
  children: ReactNode;
  className?: string;
}

const SIZES = { md: "max-w-md", lg: "max-w-lg", xl: "max-w-2xl" } as const;

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modale du Design System, reprise des modales Feedback :
 * overlay noir/30 flouté, panneau blanc rounded-2xl, ancré en bas sur mobile.
 *
 * Accessibilité : role="dialog" + aria-modal, fermeture par Échap,
 * focus placé dans la modale à l'ouverture, piégé au clavier (Tab),
 * puis rendu à l'élément déclencheur à la fermeture.
 */
const Modal = ({
  isOpen,
  onClose,
  labelledBy,
  describedBy,
  dismissible = true,
  size = "md",
  flush = false,
  children,
  className = "",
}: ModalProps) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const fallbackId = useId();
  // Garde la dernière version de onClose sans relancer l'effet d'ouverture
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  });

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Focus initial : premier élément marqué data-autofocus, sinon premier focusable
    const target =
      panel?.querySelector<HTMLElement>("[data-autofocus]") ??
      panel?.querySelector<HTMLElement>(FOCUSABLE) ??
      panel;
    target?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissibleRef.current) {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/30 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && dismissible) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? fallbackId}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`bg-surface text-ink rounded-2xl w-full ${SIZES[size]} shadow-xl focus:outline-none ${
          flush ? "max-h-[90dvh] flex flex-col overflow-hidden" : "p-5"
        } ${className}`}
      >
        {children}
      </div>
    </div>
  );
};

export default Modal;
