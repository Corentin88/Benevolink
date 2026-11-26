import { useId, useState } from "react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";

const ALT_MAX = 150;

interface GalleryAltModalProps {
  isOpen: boolean;
  initialAlt: string;
  position: number;
  onClose: () => void;
  onSave: (alt: string | null) => Promise<void>;
}

/** Texte alternatif d'une image : décrit l'image aux personnes qui ne la voient pas. */
const GalleryAltModal = ({ isOpen, initialAlt, position, onClose, onSave }: GalleryAltModalProps) => {
  const titleId = useId();
  const fieldId = useId();
  const [alt, setAlt] = useState(initialAlt);
  const [saving, setSaving] = useState(false);
  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy={titleId} flush dismissible={!saving}>
      <ModalHeader titleId={titleId} title="Texte alternatif" subtitle={`Image ${position}`} onClose={onClose} />
      <ModalBody>
        <label htmlFor={fieldId} className="mb-1 block text-sm font-medium text-ink">
          Description de l'image
        </label>
        <input
          id={fieldId}
          className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          maxLength={ALT_MAX}
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
        />
        <p className="mt-1 text-xs text-ink-subtle">
          Lue par les lecteurs d'écran. {alt.length}/{ALT_MAX} caractères.
        </p>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={saving}>
          Annuler
        </Button>
        <Button
          fullWidth
          loading={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(alt.trim() || null);
            } finally {
              setSaving(false);
            }
          }}
        >
          Enregistrer
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default GalleryAltModal;
