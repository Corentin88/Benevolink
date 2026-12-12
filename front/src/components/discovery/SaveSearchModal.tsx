import { useId, useState } from "react";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import Alert from "../ui/Alert";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { useCreateSavedSearch } from "../../services/hooks/use-discovery.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { criteriaToSaved } from "../../utils/search-criteria";
import type { SearchCriteria } from "../../interfaces/Discovery";

/** Enregistrement d'une recherche (connecté) : nom proposé, 20 recherches maximum. */
const SaveSearchModal = ({ criteria, suggestedName, onClose, onSaved }: { criteria: SearchCriteria; suggestedName: string; onClose: () => void; onSaved: () => void }) => {
  const titleId = useId();
  const [name, setName] = useState(suggestedName);
  const [error, setError] = useState("");
  const create = useCreateSavedSearch();

  const submit = async () => {
    setError("");
    try {
      await create.mutateAsync({ name: name.trim(), criteria: criteriaToSaved(criteria) });
      onSaved();
    } catch (e) {
      setError(
        getApiErrorCode(e) === "SAVED_SEARCH_LIMIT"
          ? "Vous avez atteint la limite de 20 recherches enregistrées. Supprimez-en une pour continuer."
          : getApiErrorMessage(e, "L'enregistrement a échoué."),
      );
    }
  };

  return (
    <Modal isOpen onClose={() => !create.isPending && onClose()} labelledBy={titleId} size="md" flush dismissible={!create.isPending}>
      <ModalHeader titleId={titleId} title="Enregistrer cette recherche" onClose={onClose} />
      <ModalBody className="flex flex-col gap-3">
        <label className="text-sm font-medium text-ink">
          Nom
          <input
            data-autofocus
            className="mt-1 h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p className="text-xs text-ink-subtle">Les alertes se règlent ensuite depuis vos recherches enregistrées.</p>
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={create.isPending}>
          Annuler
        </Button>
        <Button fullWidth onClick={submit} loading={create.isPending} disabled={name.trim().length < 2}>
          Enregistrer
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default SaveSearchModal;
