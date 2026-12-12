import { useId, useState } from "react";
import { Link } from "react-router";
import { ListPlus, Send } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { fieldClasses } from "../tasks/TaskEditors";
import { buttonClasses } from "../ui/button.styles";
import { APPLICATION_STATE_META, ASSIGNMENT_STATUS_META } from "../../config/applicationDisplay";
import type { MyApplications } from "../../interfaces/Application";
import type { TaskSlot } from "../../interfaces/Task";
import { useApplicationActions } from "../../services/hooks/use-application.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatSlot } from "../../utils/event-time";

/**
 * Action du bénévole sur un créneau de la fiche événement : état de sa candidature ou de sa
 * mission, sinon « Candidater » (place libre) ou « Rejoindre la liste d'attente » (complet).
 * L'API reste l'autorité (doublons, chevauchements, capacité) : ses erreurs sont affichées.
 */
const SlotApplyAction = ({
  slot,
  taskName,
  timezone,
  mine,
}: {
  slot: TaskSlot;
  taskName: string;
  timezone: string;
  mine: MyApplications | undefined;
}) => {
  // Fenêtre ouverte : son mode (candidature ou liste d'attente) est figé à l'ouverture et elle reste
  // affichée après l'envoi, même si le créneau montre aussitôt son nouvel état (message de
  // confirmation et lien « Mes candidatures » toujours lisibles).
  const [modal, setModal] = useState<{ waitlist: boolean } | null>(null);
  const dialog = modal && (
    <ApplyModal slot={slot} taskName={taskName} timezone={timezone} waitlist={modal.waitlist} onClose={() => setModal(null)} />
  );

  const assignment = mine?.assignments.find((a) => a.slot.id === slot.id && a.status !== "cancelled");
  if (assignment) {
    const meta = ASSIGNMENT_STATUS_META[assignment.status];
    return (
      <>
        <Link to="/mes-candidatures" className="inline-flex">
          <Badge tone={meta.tone}>Mission · {meta.label}</Badge>
        </Link>
        {dialog}
      </>
    );
  }
  const application = mine?.applications.find((a) =>
    a.slot.id === slot.id && ["in_progress", "waitlisted", "accept"].includes(a.state),
  );
  if (application) {
    const meta = APPLICATION_STATE_META[application.state];
    return (
      <>
        <Link to="/mes-candidatures" className="inline-flex">
          <Badge tone={meta.tone}>
            {meta.label}
            {application.waitlistPosition ? ` · n°${application.waitlistPosition}` : ""}
          </Badge>
        </Link>
        {dialog}
      </>
    );
  }
  if (slot.availability !== "open" && slot.availability !== "full") return <>{null}{dialog}</>;

  const waitlist = slot.availability === "full";
  return (
    <>
      <Button
        size="sm"
        variant={waitlist ? "secondary" : "primary"}
        icon={waitlist ? <ListPlus className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
        onClick={() => setModal({ waitlist })}
      >
        {waitlist ? "Liste d'attente" : "Candidater"}
      </Button>
      {dialog}
    </>
  );
};

const ApplyModal = ({
  slot,
  taskName,
  timezone,
  waitlist,
  onClose,
}: {
  slot: TaskSlot;
  taskName: string;
  timezone: string;
  waitlist: boolean;
  onClose: () => void;
}) => {
  const titleId = useId();
  const { apply } = useApplicationActions();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const submit = async () => {
    setError("");
    try {
      const result = (await apply.mutateAsync({ slotId: slot.id, waitlist, message: message.trim() || undefined })) as {
        state: string;
      };
      setDone(
        result.state === "waitlisted"
          ? "Vous êtes inscrit sur la liste d'attente. Si une place se libère, elle pourra vous être proposée : vous devrez alors l'accepter."
          : "Candidature envoyée. L'organisateur doit la valider : vous n'êtes pas encore affecté à ce créneau.",
      );
    } catch (e) {
      setError(getApiErrorMessage(e, "La candidature n'a pas pu être envoyée."));
    }
  };

  return (
    <Modal isOpen onClose={() => !apply.isPending && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title={waitlist ? "Rejoindre la liste d'attente" : "Candidater à ce créneau"}
        subtitle={`${taskName} · ${formatSlot(slot.start, slot.end, timezone)}`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        {done ? (
          <Alert tone="success">{done}</Alert>
        ) : (
          <>
            {waitlist && (
              <Alert tone="info">
                Ce créneau est complet. Votre rang dans la liste d'attente est conservé ; une place libérée vous sera
                proposée dans l'ordre d'inscription.
              </Alert>
            )}
            <label className="text-sm font-medium text-ink">
              Message pour l'organisateur (facultatif)
              <textarea
                className={`${fieldClasses} mt-1 min-h-20 resize-y`}
                maxLength={500}
                value={message}
                placeholder="Disponibilités, expérience utile…"
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            {error && <Alert>{error}</Alert>}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={apply.isPending}>
          {done ? "Fermer" : "Annuler"}
        </Button>
        {done ? (
          <Link to="/mes-candidatures" className={buttonClasses({ variant: "primary", fullWidth: true })}>
            Mes candidatures
          </Link>
        ) : (
          <Button fullWidth loading={apply.isPending} onClick={submit}>
            {waitlist ? "Rejoindre la liste" : "Envoyer ma candidature"}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
};

export default SlotApplyAction;
