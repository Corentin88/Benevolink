import { useId, useState, type FormEvent } from "react";
import type { OrganizationCriteria, ReportReason, ReviewWindowItem } from "../../interfaces/Engagement";
import { useReviewActions } from "../../services/hooks/use-engagement.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { REPORT_REASONS } from "../../utils/engagement";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import RatingInput from "./RatingInput";
import { ORGANIZATION_CRITERIA } from "./ReviewScores";

const TEXT_MAX = 1000;

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const textareaClasses =
  "w-full rounded-xl border border-line-strong bg-surface p-3 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

/** Compteur de caractères d'une zone de texte. */
const Counter = ({ id, length }: { id: string; length: number }) => (
  <p id={id} className="text-xs text-ink-subtle text-right mt-1">
    {length}/{TEXT_MAX}
  </p>
);

// ── Évaluer une association (dépôt ou modification avant révélation) ──────────────────

export function OrganizationReviewModal({ item, onClose }: { item: ReviewWindowItem; onClose: () => void }) {
  const titleId = useId();
  const commentId = useId();
  const counterId = useId();
  const { submit, update } = useReviewActions();
  const given = item.given;
  const [scores, setScores] = useState<Partial<OrganizationCriteria>>(given ? given.criteria : {});
  const [comment, setComment] = useState(given?.comment ?? "");
  const mutation = given ? update : submit;
  const complete = ORGANIZATION_CRITERIA.every((c) => scores[c.key] !== undefined);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!complete) return;
    const payload = { ...(scores as OrganizationCriteria), comment: comment.trim() || undefined };
    const done = { onSuccess: onClose };
    if (given) update.mutate({ reviewId: given.id, payload: { ...payload, version: given.version } }, done);
    else submit.mutate({ eventId: item.event.id, payload }, done);
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!mutation.isPending} size="lg" flush>
      <form onSubmit={onSubmit} className="flex flex-col max-h-[90vh]">
        <ModalHeader
          titleId={titleId}
          title={given ? "Modifier mon évaluation" : "Évaluer l'association"}
          subtitle={`${item.organization.name} · ${item.event.name}`}
          onClose={onClose}
        />
        <ModalBody className="space-y-4">
          <Alert tone="info">
            Votre avis reste confidentiel jusqu'à ce que l'association ait aussi déposé le sien, ou jusqu'au{" "}
            {dateFr(item.deadlineAt)}. D'ici là, vous pouvez le modifier. Il n'a aucun effet sur votre karma.
          </Alert>
          <div className="space-y-3">
            {ORGANIZATION_CRITERIA.map((c) => (
              <RatingInput
                key={c.key}
                label={c.label}
                value={scores[c.key]}
                disabled={mutation.isPending}
                onChange={(n) => setScores((s) => ({ ...s, [c.key]: n }))}
              />
            ))}
          </div>
          <div>
            <label htmlFor={commentId} className="block text-sm font-medium text-ink mb-1">
              Commentaire <span className="text-ink-subtle font-normal">(facultatif)</span>
            </label>
            <textarea
              id={commentId}
              rows={4}
              maxLength={TEXT_MAX}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-describedby={counterId}
              className={textareaClasses}
            />
            <Counter id={counterId} length={comment.length} />
          </div>
          {mutation.isError && <Alert>{getApiErrorMessage(mutation.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!complete} fullWidth>
            {given ? "Enregistrer" : "Envoyer mon avis"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

// ── Répondre à une évaluation reçue (réponse unique, modifiable) ──────────────────────

interface ResponseModalProps {
  reviewId: number;
  current: { body: string; version: number } | null;
  onClose: () => void;
  /** Qui lira la réponse (bénévole : l'association ; association : la fiche publique) */
  visibilityNote?: string;
}

export function ResponseModal({
  reviewId,
  current,
  onClose,
  visibilityNote = "Votre réponse est visible par l'association avec l'évaluation.",
}: ResponseModalProps) {
  const titleId = useId();
  const bodyId = useId();
  const counterId = useId();
  const { respond } = useReviewActions();
  const [body, setBody] = useState(current?.body ?? "");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    respond.mutate({ reviewId, body: body.trim(), version: current?.version }, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!respond.isPending} size="lg" flush>
      <form onSubmit={onSubmit} className="flex flex-col max-h-[90vh]">
        <ModalHeader
          titleId={titleId}
          title={current ? "Modifier ma réponse" : "Répondre à l'évaluation"}
          onClose={onClose}
        />
        <ModalBody className="space-y-3">
          <p className="text-sm text-ink-muted">{visibilityNote} Restez factuel et courtois.</p>
          <Alert tone="warning">
            N'indiquez aucune information personnelle (nom, téléphone, adresse, e-mail, santé…), ni la vôtre ni
            celle d'un tiers.
          </Alert>
          <div>
            <label htmlFor={bodyId} className="block text-sm font-medium text-ink mb-1">
              Réponse
            </label>
            <textarea
              id={bodyId}
              rows={5}
              required
              maxLength={TEXT_MAX}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-describedby={counterId}
              className={textareaClasses}
              data-autofocus
            />
            <Counter id={counterId} length={body.length} />
          </div>
          {respond.isError && <Alert>{getApiErrorMessage(respond.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={respond.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={respond.isPending} disabled={!body.trim()} fullWidth>
            Publier la réponse
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

// ── Contester une évaluation / signaler une réponse ──────────────────────────────────

interface ReportModalProps {
  target: { reviewId: number } | { responseId: number };
  onClose: () => void;
}

export function ReportModal({ target, onClose }: ReportModalProps) {
  const titleId = useId();
  const explanationId = useId();
  const counterId = useId();
  const { report } = useReviewActions();
  const [reason, setReason] = useState<ReportReason | "">("");
  const [explanation, setExplanation] = useState("");
  const isReview = "reviewId" in target;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason) return;
    report.mutate({ target, reason, explanation: explanation.trim() || undefined }, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!report.isPending} size="lg" flush>
      <form onSubmit={onSubmit} className="flex flex-col max-h-[90vh]">
        <ModalHeader
          titleId={titleId}
          title={isReview ? "Contester l'évaluation" : "Signaler la réponse"}
          onClose={onClose}
        />
        <ModalBody className="space-y-4">
          <p className="text-sm text-ink-muted">
            Un administrateur examinera votre demande. Le contenu reste visible pendant l'examen ; vous serez
            informé de la décision.
          </p>
          <fieldset>
            <legend className="text-sm font-medium text-ink mb-2">Motif</legend>
            <div className="space-y-1.5">
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className="flex items-center gap-2 text-sm text-ink-muted cursor-pointer">
                  <input
                    type="radio"
                    name={`${explanationId}-reason`}
                    value={r.value}
                    checked={reason === r.value}
                    onChange={() => setReason(r.value as ReportReason)}
                    className="radio radio-sm radio-success"
                  />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={explanationId} className="block text-sm font-medium text-ink mb-1">
              Précisions <span className="text-ink-subtle font-normal">(facultatif)</span>
            </label>
            <textarea
              id={explanationId}
              rows={3}
              maxLength={TEXT_MAX}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              aria-describedby={counterId}
              className={textareaClasses}
            />
            <Counter id={counterId} length={explanation.length} />
          </div>
          {report.isError && <Alert>{getApiErrorMessage(report.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={report.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={report.isPending} disabled={!reason} fullWidth>
            Envoyer
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
