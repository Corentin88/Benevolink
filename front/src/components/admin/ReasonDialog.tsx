import { useId, useState, type FormEvent, type ReactNode } from "react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";

interface ReasonDialogProps {
  title: string;
  /** Conséquence de l'action, affichée avant confirmation */
  message: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  /** Libellé du champ obligatoire */
  reasonLabel?: string;
  /** Bornes du motif (défaut : 1 à 1000 caractères) */
  minLength?: number;
  maxLength?: number;
  loading: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/**
 * Confirmation d'une action d'administration sensible, avec motif OBLIGATOIRE (trace du
 * journal). Le motif est un texte brut, jamais interprété en HTML.
 */
export default function ReasonDialog({
  title,
  message,
  confirmLabel,
  tone = "primary",
  reasonLabel = "Motif (obligatoire, conservé dans l'historique)",
  minLength = 1,
  maxLength = 1000,
  loading,
  error,
  onConfirm,
  onClose,
}: ReasonDialogProps) {
  const titleId = useId();
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length >= minLength) onConfirm(reason.trim());
  };
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!loading} size="lg" flush>
      <form onSubmit={submit} className="flex flex-col max-h-[90vh]">
        <ModalHeader titleId={titleId} title={title} onClose={onClose} />
        <ModalBody className="space-y-3">
          <div className="text-sm text-ink-muted">{message}</div>
          <div>
            <label htmlFor={fieldId} className="block text-sm font-medium text-ink mb-1">
              {reasonLabel}
            </label>
            <textarea
              id={fieldId}
              rows={3}
              required
              maxLength={maxLength}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-line-strong bg-surface p-3 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              data-autofocus
            />
          </div>
          {error && <Alert>{error}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={loading} fullWidth>
            Annuler
          </Button>
          <Button type="submit" variant={tone} loading={loading} disabled={reason.trim().length < minLength} fullWidth>
            {confirmLabel}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
