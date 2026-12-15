import { useId, useState } from "react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import type { TaskSlot } from "../../interfaces/Task";
import { formatSlot } from "../../utils/event-time";

export default function DemoApplyAction({ slot, taskName, timezone }: {
  slot: TaskSlot;
  taskName: string;
  timezone: string;
}) {
  const [dialog, setDialog] = useState<"closed" | "confirm" | "accepted" | "waitlisted">("closed");
  const titleId = useId();
  if (slot.availability !== "open" && slot.availability !== "full") return null;
  const close = () => setDialog("closed");

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setDialog("confirm")} data-cy="demo-apply">
        Simuler une candidature
      </Button>
      <Modal isOpen={dialog !== "closed"} onClose={close} labelledBy={titleId} flush>
        <ModalHeader titleId={titleId} title="Candidature de démonstration" subtitle={taskName} onClose={close} />
        <ModalBody>
          <p className="text-sm text-ink-muted">{formatSlot(slot.start, slot.end, timezone)}</p>
          {dialog === "confirm" && (
            <p className="mt-3 text-sm text-ink">Essayez ce parcours sans engagement de bénévolat et sans donnée personnelle.</p>
          )}
          <div role="status">
            {(dialog === "waitlisted" || dialog === "accepted") && (
              <p className="mt-3 text-sm font-medium text-ink" data-cy="demo-apply-result">
                {dialog === "waitlisted"
                  ? "Réponse simulée : créneau complet, vous seriez placé sur liste d’attente."
                  : "Réponse simulée : votre candidature serait acceptée."}
              </p>
            )}
          </div>
        </ModalBody>
        <ModalFooter>
          {dialog === "confirm" && (
            <Button size="sm" variant="secondary" onClick={close}>Annuler</Button>
          )}
          <Button size="sm" onClick={dialog === "confirm"
            ? () => setDialog(slot.availability === "full" ? "waitlisted" : "accepted")
            : close}
          >
            {dialog === "confirm" ? "Lancer la simulation" : "Fermer"}
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
