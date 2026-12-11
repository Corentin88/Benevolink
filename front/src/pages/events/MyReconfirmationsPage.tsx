import { useId, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, CalendarClock, X } from "lucide-react";
import PageHeader from "../../components/Header";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import Modal from "../../components/ui/Modal";
import UiEmptyState from "../../components/ui/EmptyState";
import { ModalBody, ModalFooter, ModalHeader } from "../../components/ui/ModalSections";
import { fieldClasses } from "../../components/tasks/TaskEditors";
import { RECONFIRMATION_STATUS_META } from "../../config/reconfirmationDisplay";
import type { MyReconfirmation } from "../../interfaces/Schedule";
import { useMyReconfirmations, useReconfirmationAnswers } from "../../services/hooks/use-schedule.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatEventDate, formatEventTime, formatSlot } from "../../utils/event-time";
import { isDetachedFeedback } from "../../utils/my-applications";

type Filter = "pending" | "history";

/**
 * Changements d'horaires de mes missions (BL-EVT-03, REC-08) : j'accepte ou je refuse chaque
 * nouvel horaire. L'ancien accord ne vaut jamais pour le nouvel horaire ; sans réponse avant le
 * début du créneau, la participation est annulée.
 */
const MyReconfirmationsPage = () => {
  const { data = [], isLoading, isError, error } = useMyReconfirmations();
  const { accept, refuse } = useReconfirmationAnswers();
  const [filter, setFilter] = useState<Filter>("pending");
  const [refusing, setRefusing] = useState<MyReconfirmation | null>(null);
  const [feedback, setFeedback] = useState<{ id: number; tone: "success" | "error"; text: string } | null>(null);

  const pending = data.filter((r) => r.status === "pending");
  const history = data.filter((r) => r.status !== "pending");
  const visible = filter === "pending" ? pending : history;

  const answer = async (r: MyReconfirmation, action: () => Promise<unknown>, success: string) => {
    setFeedback(null);
    try {
      await action();
      setFeedback({ id: r.id, tone: "success", text: success });
    } catch (e) {
      setFeedback({ id: r.id, tone: "error", text: getApiErrorMessage(e, "Votre réponse n'a pas pu être enregistrée.") });
    }
  };

  return (
    <>
      <PageHeader
        title="Changements d'horaires"
        subtitle="Confirmez ou refusez les nouveaux horaires de vos missions"
        maxWidth="max-w-3xl"
        backButton={{ fallbackTo: "/profile-benevole/ProfileHistory", label: "Mes missions" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          {isLoading ? (
            <LoadingState label="Chargement…" className="py-10" />
          ) : isError ? (
            <Alert>{getApiErrorMessage(error, "Impossible de charger vos changements d'horaires.")}</Alert>
          ) : data.length === 0 ? (
            <UiEmptyState
              icon={<CalendarClock className="w-6 h-6" />}
              title="Aucun changement d'horaire"
              description="Si un organisateur modifie l'horaire d'une de vos missions, vous pourrez l'accepter ou le refuser ici."
            />
          ) : (
            <>
              <FilterChips
                label="Filtrer"
                options={[
                  { value: "pending", label: "À traiter", count: pending.length },
                  { value: "history", label: "Historique", count: history.length },
                ]}
                value={filter}
                onChange={setFilter}
              />
              {/* Réponse enregistrée : la carte quitte « À traiter », son message s'affiche ici */}
              {feedback &&
                isDetachedFeedback(
                  `r${feedback.id}`,
                  visible.map((r) => `r${r.id}`),
                ) && <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>}
              {visible.length === 0 && (
                <p className="text-sm text-ink-muted">
                  {filter === "pending" ? "Aucune réponse en attente : tout est à jour." : "Aucune réponse passée."}
                </p>
              )}
              <ul className="flex flex-col gap-3">
                {visible.map((r) => {
                  const tz = r.event.timezone;
                  const meta = RECONFIRMATION_STATUS_META[r.status];
                  const busy =
                    (accept.isPending && accept.variables === r.id) ||
                    (refuse.isPending && refuse.variables?.id === r.id);
                  return (
                    <Card as="li" key={r.id} className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link to={`/event/${r.event.id}`} className="font-semibold text-ink hover:underline">
                            {r.event.name ?? "Événement"}
                          </Link>
                          <p className="text-sm text-ink-muted">
                            {r.task.name}
                            {r.kind === "application" ? " · candidature en attente" : ""}
                          </p>
                        </div>
                        <Badge tone={meta.tone} dot>
                          {meta.label}
                        </Badge>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-sm">
                        <span className="text-ink-muted">
                          <span className="sr-only">Horaire accepté : </span>
                          <span className="line-through decoration-ink-subtle">
                            {formatSlot(r.previousStart, r.previousEnd, tz)}
                          </span>
                        </span>
                        <ArrowRight className="hidden sm:block w-4 h-4 text-ink-subtle" aria-hidden="true" />
                        <span className="font-medium text-ink">
                          <span className="sr-only">Nouvel horaire : </span>
                          {formatSlot(r.proposedStart, r.proposedEnd, tz)}
                        </span>
                      </div>
                      {r.reason && <p className="text-sm text-ink-muted">Motif : {r.reason}</p>}
                      {r.status === "pending" && (
                        <p className="text-xs text-ink-subtle">
                          Répondez avant le {formatEventDate(r.respondBefore, tz)} à {formatEventTime(r.respondBefore, tz)}
                          . Votre place est conservée en attendant ; sans réponse, votre participation sera annulée.
                        </p>
                      )}
                      {r.status === "pending" && r.conflict && (
                        <Alert tone="warning">
                          Ce nouvel horaire chevauche une autre de vos missions confirmées : vous ne pourrez l'accepter
                          qu'après avoir libéré l'autre mission.
                        </Alert>
                      )}
                      {r.status === "refused" && (
                        <p className="text-xs text-ink-subtle">
                          Vous avez refusé ce nouvel horaire : votre participation à ce créneau est annulée.
                          {r.note ? ` Votre message : « ${r.note} »` : ""}
                        </p>
                      )}
                      {feedback?.id === r.id && (
                        <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>
                      )}
                      {r.status === "pending" && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button
                            size="sm"
                            icon={<Check className="w-4 h-4" />}
                            loading={accept.isPending && accept.variables === r.id}
                            disabled={busy || r.conflict}
                            onClick={() =>
                              answer(r, () => accept.mutateAsync(r.id), "Nouvel horaire accepté : votre participation est confirmée.")
                            }
                          >
                            Accepter le nouvel horaire
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-soft"
                            icon={<X className="w-4 h-4" />}
                            disabled={busy}
                            onClick={() => setRefusing(r)}
                          >
                            Refuser
                          </Button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>

      {refusing && (
        <RefuseModal
          reconfirmation={refusing}
          loading={refuse.isPending}
          onClose={() => setRefusing(null)}
          onConfirm={async (note) => {
            const target = refusing;
            setRefusing(null);
            await answer(
              target,
              () => refuse.mutateAsync({ id: target.id, note }),
              "Refus enregistré : votre participation à ce créneau est annulée et l'organisateur est informé.",
            );
          }}
        />
      )}
    </>
  );
};

const RefuseModal = ({
  reconfirmation,
  loading,
  onClose,
  onConfirm,
}: {
  reconfirmation: MyReconfirmation;
  loading: boolean;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) => {
  const titleId = useId();
  const [note, setNote] = useState("");
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title="Refuser le nouvel horaire ?"
        subtitle={`${reconfirmation.task.name} · ${formatSlot(
          reconfirmation.proposedStart,
          reconfirmation.proposedEnd,
          reconfirmation.event.timezone,
        )}`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        <Alert tone="warning">
          L'ancien horaire n'existe plus : refuser annule votre participation à ce créneau et libère votre place.
        </Alert>
        <label className="text-sm font-medium text-ink">
          Message pour l'organisateur (facultatif)
          <textarea
            className={`${fieldClasses} mt-1 min-h-20 resize-y`}
            maxLength={255}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose}>
          Retour
        </Button>
        <Button variant="danger" fullWidth loading={loading} onClick={() => onConfirm(note.trim())}>
          Refuser l'horaire
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default MyReconfirmationsPage;
