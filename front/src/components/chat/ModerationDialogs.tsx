import { useState } from "react";
import ReasonDialog from "../admin/ReasonDialog";
import { ChatApi } from "../../services/api/Chat.api";
import { useInvalidateModeration } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { displayName } from "../../utils/chat";
import { EXCLUSION_EFFECTS, moderationErrorText, REASON_MAX, REASON_MIN } from "../../utils/chat-moderation";
import type { PublicIdentity } from "../../interfaces/Chat";

const REASON_LABEL = `Motif (obligatoire, ${REASON_MIN} à ${REASON_MAX} caractères, communiqué à la personne concernée)`;

interface DialogProps {
  person: PublicIdentity;
  onClose: () => void;
  onDone: (notice: string) => void;
}

/** Avertissement : trace conservée, aucune sanction automatique. */
export const WarnDialog = ({ roomId, person, messageId, onClose, onDone }: DialogProps & { roomId: number; messageId?: number }) => {
  const invalidate = useInvalidateModeration();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async (reason: string) => {
    setBusy(true);
    setError("");
    try {
      await ChatApi.warn(roomId, { userId: person.userId, reason, messageId });
      invalidate();
      onDone(`Avertissement envoyé à ${displayName(person)}.`);
      onClose();
    } catch (cause) {
      setError(moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "L'avertissement n'a pas pu être envoyé."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ReasonDialog
      title={`Avertir ${displayName(person)}`}
      message="La personne reçoit une notification avec votre motif. Cet avertissement est conservé dans l'historique de modération de l'événement."
      confirmLabel="Envoyer l'avertissement"
      reasonLabel={REASON_LABEL}
      minLength={REASON_MIN}
      maxLength={REASON_MAX}
      loading={busy}
      error={error || null}
      onConfirm={(reason) => void confirm(reason)}
      onClose={onClose}
    />
  );
};

/** Exclusion de l'événement (organisateur principal) : effets détaillés avant confirmation. */
export const ExcludeDialog = ({ eventId, person, onClose, onDone }: DialogProps & { eventId: number }) => {
  const invalidate = useInvalidateModeration();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async (reason: string) => {
    setBusy(true);
    setError("");
    try {
      const result = await ChatApi.exclude(eventId, { userId: person.userId, reason });
      invalidate();
      const n = result.cancelledAssignments;
      onDone(
        `${displayName(person)} est exclu de l'événement (${n} affectation${n > 1 ? "s" : ""} annulée${n > 1 ? "s" : ""}).`,
      );
      onClose();
    } catch (cause) {
      setError(moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "L'exclusion n'a pas pu être prononcée."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ReasonDialog
      title={`Exclure ${displayName(person)} de l'événement`}
      message={
        <div className="space-y-2">
          <p className="font-medium text-ink">Cette décision est lourde de conséquences :</p>
          <ul className="list-disc space-y-1 pl-5">
            {EXCLUSION_EFFECTS.map((effect) => (
              <li key={effect}>{effect}</li>
            ))}
          </ul>
          <p>La personne est informée et peut contester auprès de l'administration.</p>
        </div>
      }
      confirmLabel="Exclure de l'événement"
      tone="danger"
      reasonLabel={REASON_LABEL}
      minLength={REASON_MIN}
      maxLength={REASON_MAX}
      loading={busy}
      error={error || null}
      onConfirm={(reason) => void confirm(reason)}
      onClose={onClose}
    />
  );
};
