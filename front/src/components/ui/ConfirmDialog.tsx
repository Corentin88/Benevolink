import { useId, type ReactNode } from "react";
import { Check, Trash2 } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";

type ConfirmTone = "brand" | "danger";

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" pour une suppression, "brand" pour une validation */
  tone?: ConfirmTone;
  /** Icône personnalisée (sinon corbeille ou coche selon le ton) */
  icon?: ReactNode;
  /** Action en cours : spinner sur le bouton, fermeture bloquée */
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const iconStyles: Record<ConfirmTone, string> = {
  brand: "bg-brand-50 text-brand-600",
  danger: "bg-red-50 text-red-600",
};

/**
 * Confirmation du Design System — mise en page de la ConfirmModal Feedback :
 * pastille d'icône centrée, titre, sous-texte, deux boutons côte à côte.
 * Le focus initial est posé sur « Annuler » (choix le moins risqué).
 */
const ConfirmDialog = ({
  isOpen,
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  tone = "brand",
  icon,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => {
  const titleId = useId();
  const descId = useId();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      labelledBy={titleId}
      describedBy={message ? descId : undefined}
      dismissible={!loading}
    >
      <div className="text-center mb-5">
        <div
          className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 ${iconStyles[tone]}`}
          aria-hidden="true"
        >
          {icon ?? (tone === "danger" ? <Trash2 className="w-5 h-5" /> : <Check className="w-5 h-5" />)}
        </div>
        <h2 id={titleId} className="text-base font-semibold text-ink">
          {title}
        </h2>
        {message && (
          <p id={descId} className="text-sm text-ink-muted mt-1">
            {message}
          </p>
        )}
      </div>

      <div className="flex gap-2">
        <Button variant="secondary" fullWidth onClick={onCancel} disabled={loading} data-autofocus>
          {cancelLabel}
        </Button>
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          fullWidth
          onClick={onConfirm}
          loading={loading}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
};

export default ConfirmDialog;
