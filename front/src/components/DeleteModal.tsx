import ConfirmDialog from "./ui/ConfirmDialog";

interface DeleteModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title?: string;
  message?: string;
  /** Suppression en cours : spinner + fermeture bloquée */
  loading?: boolean;
}

/**
 * Confirmation de suppression. API inchangée (associations, utilisateurs, domaines) ;
 * le rendu s'appuie désormais sur le ConfirmDialog du Design System.
 */
const DeleteModal = ({
  isOpen,
  onConfirm,
  onCancel,
  title = "Supprimer l'association",
  message = "Êtes-vous sûr de vouloir supprimer cette association ? Cette action est irréversible.",
  loading = false,
}: DeleteModalProps) => (
  <ConfirmDialog
    isOpen={isOpen}
    tone="danger"
    title={title}
    message={message}
    confirmLabel="Supprimer"
    loading={loading}
    onConfirm={onConfirm}
    onCancel={onCancel}
  />
);

export default DeleteModal;
