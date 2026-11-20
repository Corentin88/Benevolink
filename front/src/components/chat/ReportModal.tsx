import { useId, useState, type FormEvent } from "react";
import { Flag } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { ChatApi } from "../../services/api/Chat.api";
import { useInvalidateModeration } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { ChatReportReason, ChatReportTargetType } from "../../interfaces/Chat";
import { DETAILS_MAX, moderationErrorText, REPORT_REASON_LABELS, REPORT_REASONS } from "../../utils/chat-moderation";

export interface ReportTarget {
  roomId: number;
  targetType: ChatReportTargetType;
  messageId?: number;
  attachmentId?: number;
  userId?: number;
  moderationId?: number;
}

interface ReportModalProps {
  target: ReportTarget;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onDone?: (result: { id: number; route: "team" | "admin" }) => void;
}

/**
 * Signalement d'un contenu, d'un comportement ou d'une décision de modération. L'identité du
 * déclarant n'est jamais communiquée à la personne signalée. Une contestation va toujours à
 * l'administration.
 */
const ReportModal = ({ target, title = "Signaler", subtitle, onClose, onDone }: ReportModalProps) => {
  const titleId = useId();
  const detailsId = useId();
  const adminId = useId();
  const invalidate = useInvalidateModeration();
  const [reason, setReason] = useState<ChatReportReason | "">("");
  const [details, setDetails] = useState("");
  const [toAdmin, setToAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<"team" | "admin" | null>(null);
  const contest = target.targetType === "moderation";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!reason) return;
    setBusy(true);
    setError("");
    try {
      const result = await ChatApi.createReport({
        ...target,
        reason,
        details: details.trim() || undefined,
        toAdmin: contest ? undefined : toAdmin || undefined,
      });
      setSent(result.route);
      invalidate();
      onDone?.(result);
    } catch (cause) {
      setError(
        moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "Le signalement n'a pas pu être envoyé."),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="lg" flush dismissible={!busy}>
      {/* Formulaire = colonne flex rétrécissable : en-tête et pied fixes, seul le corps défile */}
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} />
        <ModalBody className="flex flex-col gap-4">
          {sent ? (
            <Alert tone="success">
              {sent === "admin"
                ? "Votre signalement a été transmis à l'administration. Vous pouvez suivre son état dans « Modération et signalements »."
                : "Votre signalement a été transmis à l'équipe de l'événement. Vous pouvez suivre son état dans « Modération et signalements »."}
            </Alert>
          ) : (
            <>
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-ink">Motif (obligatoire)</legend>
                <div className="flex flex-col gap-1">
                  {REPORT_REASONS.map((value) => (
                    <label key={value} className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm text-ink hover:bg-gray-50">
                      <input
                        type="radio"
                        name="chat-report-reason"
                        value={value}
                        checked={reason === value}
                        onChange={() => setReason(value)}
                        className="h-4 w-4 accent-brand-600"
                      />
                      {REPORT_REASON_LABELS[value]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label htmlFor={detailsId} className="mb-1 block text-sm font-medium text-ink">
                  Précisions (facultatif)
                </label>
                <textarea
                  id={detailsId}
                  value={details}
                  rows={3}
                  maxLength={DETAILS_MAX}
                  onChange={(event) => setDetails(event.target.value)}
                  className="w-full resize-y rounded-xl border border-line-strong bg-surface p-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
                <p className="mt-1 text-xs text-ink-subtle">
                  {details.length} / {DETAILS_MAX}
                </p>
              </div>
              {contest ? (
                <p className="text-sm text-ink-muted">La contestation est examinée par l'administration.</p>
              ) : (
                <label htmlFor={adminId} className="flex items-start gap-2 text-sm text-ink">
                  <input
                    id={adminId}
                    type="checkbox"
                    checked={toAdmin}
                    onChange={(event) => setToAdmin(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-brand-600"
                  />
                  <span>
                    Transmettre directement à l'administration
                    <span className="block text-xs text-ink-subtle">
                      Sinon, l'équipe de l'événement examine d'abord votre signalement.
                    </span>
                  </span>
                </label>
              )}
              {error && <Alert>{error}</Alert>}
            </>
          )}
        </ModalBody>
        {/* Garantie de confidentialité toujours visible au moment d'envoyer (hors zone défilante) */}
        {!sent && (
          <p className="shrink-0 px-5 pb-3 text-xs text-ink-muted sm:px-6">
            Votre identité n'est jamais communiquée à la personne signalée.
          </p>
        )}
        <ModalFooter>
          {sent ? (
            <Button fullWidth onClick={onClose}>
              Fermer
            </Button>
          ) : (
            <>
              <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" fullWidth loading={busy} disabled={!reason} icon={<Flag className="h-4 w-4" />}>
                Envoyer le signalement
              </Button>
            </>
          )}
        </ModalFooter>
      </form>
    </Modal>
  );
};

export default ReportModal;
