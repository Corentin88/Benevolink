import { useId, useMemo, useState, type ReactNode } from "react";
import { Check, Download, FileText, Hourglass, Send, Undo2, UserMinus, UserRound, X } from "lucide-react";
import Alert from "../ui/Alert";
import Badge, { type BadgeTone } from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import ConfirmDialog from "../ui/ConfirmDialog";
import FilterChips from "../ui/FilterChips";
import Modal from "../ui/Modal";
import UiEmptyState from "../ui/EmptyState";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { fieldClasses } from "../tasks/TaskEditors";
import { OFFER_STATUS_META, WITHDRAWAL_STATUS_META } from "../../config/applicationDisplay";
import type {
  ApplicationState,
  EventApplications,
  ManagedApplication,
  ManagedSlot,
  ManagedWithdrawal,
} from "../../interfaces/Application";
import { ApplicationApi } from "../../services/api/Application.api";
import { useOrganizerApplicationActions } from "../../services/hooks/use-application.service";
import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import ScanStatusBadge from "../attachments/ScanStatusBadge";
import { SCANNING_MESSAGE, scanStatusMeta } from "../../utils/chat-files";
import { formatEventDate, formatEventTime, formatSlot } from "../../utils/event-time";
import { experienceLabel, isMissionBadge, orderHighlights, reviewsLabel } from "../../utils/engagement";
import VolunteerProfileModal from "../engagement/VolunteerProfileModal";

type Feedback = { tone: "success" | "error"; text: string } | null;

/** États d'une candidature, vus par l'équipe de l'association. */
const STATE_META: Record<ApplicationState, { label: string; tone: BadgeTone }> = {
  in_progress: { label: "À traiter", tone: "warning" },
  waitlisted: { label: "Liste d'attente", tone: "info" },
  accept: { label: "Acceptée", tone: "brand" },
  denied: { label: "Refusée", tone: "danger" },
  withdrawn: { label: "Retirée par le bénévole", tone: "neutral" },
  cancelled: { label: "Annulée", tone: "neutral" },
};

const dateTime = (iso: string, tz: string) => `${formatEventDate(iso, tz)} à ${formatEventTime(iso, tz)}`;

function useRunner() {
  const [feedback, setFeedback] = useState<Feedback>(null);
  const run = async (action: () => Promise<unknown>, success: string) => {
    setFeedback(null);
    try {
      await action();
      setFeedback({ tone: "success", text: success });
    } catch (e) {
      setFeedback({ tone: "error", text: getApiErrorMessage(e, "L'opération a échoué.") });
    }
  };
  const banner = feedback ? (
    <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>
  ) : null;
  return { run, banner };
}

/** Jauge de capacité : places occupées, réservées par une proposition, libres. */
export const CapacityBar = ({ slot }: { slot: ManagedSlot }) => {
  const pct = (n: number) => `${slot.capacity ? Math.min(100, (n / slot.capacity) * 100) : 0}%`;
  return (
    <div className="flex flex-col gap-1">
      <div
        className="flex h-2 w-full overflow-hidden rounded-full bg-gray-100"
        role="img"
        aria-label={`${slot.held} place(s) occupée(s), ${slot.offered} réservée(s), ${slot.free} libre(s) sur ${slot.capacity}`}
      >
        <span className="bg-brand-600" style={{ width: pct(slot.held) }} />
        <span className="bg-amber-400" style={{ width: pct(slot.offered) }} />
      </div>
      <p className="text-xs text-ink-muted">
        {slot.held}/{slot.capacity} occupée{slot.held > 1 ? "s" : ""}
        {slot.offered > 0 && ` · ${slot.offered} réservée${slot.offered > 1 ? "s" : ""} (proposition en cours)`} ·{" "}
        <span className={slot.free === 0 ? "font-medium text-red-700" : "font-medium text-brand-700"}>
          {slot.free === 0 ? "complet" : `${slot.free} libre${slot.free > 1 ? "s" : ""}`}
        </span>
      </p>
    </div>
  );
};

const SlotTitle = ({ slot, tz }: { slot: ManagedSlot; tz: string }) => (
  <div className="flex flex-wrap items-center gap-2">
    <span className="font-medium text-ink">{slot.task.name}</span>
    <span className="text-sm text-ink-muted">{formatSlot(slot.start, slot.end, tz)}</span>
    {slot.status === "cancelled" && <Badge tone="danger">Créneau annulé</Badge>}
    {slot.status === "closed" && <Badge>Inscriptions fermées</Badge>}
  </div>
);

/**
 * Candidat : nom, compétences et repères de réputation compacts (karma, avis, participations,
 * badges utiles à la mission en premier). Information seule : aucun tri ni refus automatique ;
 * un nouveau bénévole reste un candidat légitime. Profil détaillé chargé à la demande.
 */
const VolunteerLine = ({
  app,
  eventId,
  slot,
  karmaMax,
}: {
  app: ManagedApplication;
  eventId: number;
  slot: ManagedSlot;
  /** Plafond du karma fourni par l'API */
  karmaMax: number;
}) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const v = app.volunteer;
  const categories = slot.task.categories ?? [];
  const badges = orderHighlights(v.experience?.badges ?? [], categories);
  const realized = v.experience?.realizedEvents ?? 0;
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink">{v.name}</span>
        {!v.emailVerified && <Badge tone="warning">Adresse non vérifiée</Badge>}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        <span>{experienceLabel(realized)}</span>
        {v.karma !== null && realized > 0 && (
          <span>
            Karma <span className="font-medium text-ink tabular-nums">{v.karma}</span>/{karmaMax}
          </span>
        )}
        <span>{reviewsLabel(v.reviews)}</span>
      </p>
      {badges.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Badges utiles pour cette mission">
          {badges.map((b) => {
            const mission = isMissionBadge(b, categories);
            return (
              <li key={b.code}>
                <Badge tone={mission ? "brand" : "neutral"}>
                  {b.name}
                  {mission && <span className="sr-only"> (catégorie de la mission)</span>}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      {v.skills.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {v.skills.map((s) => (
            <Badge key={s} tone="neutral">
              {s}
            </Badge>
          ))}
        </div>
      )}
      {v.karma !== null && (
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="self-start inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 hover:underline"
        >
          <UserRound className="w-3.5 h-3.5" aria-hidden="true" />
          Voir le profil
        </button>
      )}
      {profileOpen && (
        <VolunteerProfileModal eventId={eventId} volunteerId={v.id} name={v.name} onClose={() => setProfileOpen(false)} />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// Candidatures
// ---------------------------------------------------------------------------------------------

type StateFilter = "pending" | "waitlisted" | "accept" | "denied" | "closed" | "all";
const STATE_FILTERS: Record<StateFilter, (s: ApplicationState) => boolean> = {
  pending: (s) => s === "in_progress",
  waitlisted: (s) => s === "waitlisted",
  accept: (s) => s === "accept",
  denied: (s) => s === "denied",
  closed: (s) => s === "withdrawn" || s === "cancelled",
  all: () => true,
};

export const ApplicationsPanel = ({ data, readOnly }: { data: EventApplications; readOnly: boolean }) => {
  const tz = data.event.timezone;
  const actions = useOrganizerApplicationActions();
  const { run, banner } = useRunner();
  const [taskId, setTaskId] = useState("all");
  const [slotId, setSlotId] = useState("all");
  const [state, setState] = useState<StateFilter>("pending");
  const [accepting, setAccepting] = useState<ManagedApplication | null>(null);
  const [denying, setDenying] = useState<ManagedApplication | null>(null);

  const tasks = useMemo(() => {
    const map = new Map<number, string>();
    data.slots.forEach((s) => map.set(s.task.id, s.task.name));
    return [...map.entries()];
  }, [data.slots]);
  const slotById = useMemo(() => new Map(data.slots.map((s) => [s.id, s])), [data.slots]);
  const slots = data.slots.filter((s) => taskId === "all" || String(s.task.id) === taskId);
  const inScope = data.applications.filter((a) => {
    const slot = slotById.get(a.slotId)!;
    return (taskId === "all" || String(slot.task.id) === taskId) && (slotId === "all" || String(a.slotId) === slotId);
  });
  const shown = inScope.filter((a) => STATE_FILTERS[state](a.state));
  const count = (f: StateFilter) => inScope.filter((a) => STATE_FILTERS[f](a.state)).length;
  const scopeSlots = slots.filter((s) => slotId === "all" || String(s.id) === slotId);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-ink">
          Tâche
          <select
            className={`${fieldClasses} mt-1`}
            value={taskId}
            onChange={(e) => {
              setTaskId(e.target.value);
              setSlotId("all");
            }}
          >
            <option value="all">Toutes les tâches</option>
            {tasks.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-ink">
          Créneau
          <select className={`${fieldClasses} mt-1`} value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="all">Tous les créneaux</option>
            {slots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.task.name} · {formatSlot(s.start, s.end, tz)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {scopeSlots.length > 0 && (
        <details className="group rounded-xl border border-gray-200 bg-white px-4 py-3" open={scopeSlots.length <= 4}>
          <summary className="cursor-pointer text-sm font-medium text-ink">
            Capacité des créneaux ({scopeSlots.length})
          </summary>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {scopeSlots.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 rounded-lg bg-gray-50 p-3">
                <SlotTitle slot={s} tz={tz} />
                <CapacityBar slot={s} />
              </li>
            ))}
          </ul>
        </details>
      )}

      <FilterChips
        label="Statut"
        value={state}
        onChange={setState}
        options={[
          { value: "pending", label: "À traiter", count: count("pending") },
          { value: "waitlisted", label: "Liste d'attente", count: count("waitlisted") },
          { value: "accept", label: "Acceptées", count: count("accept") },
          { value: "denied", label: "Refusées", count: count("denied") },
          { value: "closed", label: "Retirées / annulées", count: count("closed") },
          { value: "all", label: "Toutes", count: inScope.length },
        ]}
      />
      {banner}

      {shown.length === 0 ? (
        <UiEmptyState
          icon={<Hourglass className="w-6 h-6" />}
          title="Aucune candidature"
          description="Aucune candidature ne correspond à ces filtres."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((a) => {
            const slot = slotById.get(a.slotId)!;
            const meta = STATE_META[a.state];
            const canDecide = !readOnly && a.state === "in_progress";
            return (
              <Card as="li" key={a.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <VolunteerLine app={a} eventId={data.event.id} slot={slot} karmaMax={data.karmaScale.max} />
                  <Badge tone={meta.tone}>
                    {meta.label}
                    {a.waitlistPosition ? ` · n°${a.waitlistPosition}` : ""}
                  </Badge>
                </div>
                <SlotTitle slot={slot} tz={tz} />
                {a.message && (
                  <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-ink">« {a.message} »</p>
                )}
                <p className="text-xs text-ink-muted">
                  Candidature du {dateTime(a.createdAt, tz)}
                  {a.decidedAt &&
                    (a.state === "accept" || a.state === "denied") &&
                    ` · ${a.state === "accept" ? "acceptée" : "refusée"} le ${dateTime(a.decidedAt, tz)}${a.decidedBy ? ` par ${a.decidedBy}` : ""}`}
                  {a.withdrawnAt && ` · retirée le ${dateTime(a.withdrawnAt, tz)}`}
                </p>
                {a.decisionNote && <p className="text-sm text-ink-muted">Motif : {a.decisionNote}</p>}
                {canDecide && a.blockers.length > 0 && (
                  <Alert tone="warning">
                    <span className="font-medium">Acceptation impossible pour l'instant :</span>
                    <ul className="mt-1 list-disc pl-5">
                      {a.blockers.map((b) => (
                        <li key={b.code}>{b.message}</li>
                      ))}
                    </ul>
                  </Alert>
                )}
                {canDecide && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      icon={<Check className="w-4 h-4" />}
                      disabled={a.blockers.length > 0}
                      onClick={() => setAccepting(a)}
                    >
                      Accepter
                    </Button>
                    <Button size="sm" variant="danger-soft" icon={<X className="w-4 h-4" />} onClick={() => setDenying(a)}>
                      Refuser
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        isOpen={accepting !== null}
        title="Accepter cette candidature ?"
        message={
          accepting &&
          `${accepting.volunteer.name} sera affecté(e) au créneau « ${slotById.get(accepting.slotId)!.task.name} » (${formatSlot(
            slotById.get(accepting.slotId)!.start,
            slotById.get(accepting.slotId)!.end,
            tz,
          )}). La mission est confirmée immédiatement et occupe une place.`
        }
        confirmLabel="Accepter"
        loading={actions.decide.isPending}
        onCancel={() => setAccepting(null)}
        onConfirm={async () => {
          const target = accepting!;
          setAccepting(null);
          await run(
            () => actions.decide.mutateAsync({ id: target.id, decision: "accept" }),
            `Candidature de ${target.volunteer.name} acceptée : mission confirmée.`,
          );
        }}
      />
      {denying && (
        <NoteModal
          title="Refuser cette candidature ?"
          subtitle={`${denying.volunteer.name} · ${slotById.get(denying.slotId)!.task.name}`}
          intro={
            denying.state === "waitlisted"
              ? "Le bénévole sortira de la liste d'attente ; une proposition en cours lui sera retirée."
              : "Le bénévole verra sa candidature refusée. Il pourra candidater de nouveau si le créneau reste ouvert."
          }
          label="Motif communiqué au bénévole (facultatif)"
          confirmLabel="Refuser la candidature"
          loading={actions.decide.isPending}
          onClose={() => setDenying(null)}
          onConfirm={async (note) => {
            const target = denying;
            setDenying(null);
            await run(
              () => actions.decide.mutateAsync({ id: target.id, decision: "deny", note }),
              `Candidature de ${target.volunteer.name} refusée.`,
            );
          }}
        />
      )}
    </div>
  );
};

/** Fenêtre de confirmation avec note facultative. */
const NoteModal = ({
  title,
  subtitle,
  intro,
  label,
  confirmLabel,
  loading,
  onClose,
  onConfirm,
}: {
  title: string;
  subtitle: string;
  intro: ReactNode;
  label: string;
  confirmLabel: string;
  loading: boolean;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) => {
  const titleId = useId();
  const [note, setNote] = useState("");
  return (
    <Modal isOpen onClose={() => !loading && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} />
      <ModalBody className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">{intro}</p>
        <label className="text-sm font-medium text-ink">
          {label}
          <textarea
            className={`${fieldClasses} mt-1 min-h-20 resize-y`}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={loading}>
          Annuler
        </Button>
        <Button variant="danger" fullWidth loading={loading} onClick={() => onConfirm(note.trim())}>
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Listes d'attente
// ---------------------------------------------------------------------------------------------

type OfferAction =
  | { kind: "offer"; app: ManagedApplication; slot: ManagedSlot }
  | { kind: "cancel"; app: ManagedApplication; offerId: number }
  | { kind: "remove"; app: ManagedApplication }
  | null;

export const WaitlistPanel = ({ data, readOnly }: { data: EventApplications; readOnly: boolean }) => {
  const tz = data.event.timezone;
  const actions = useOrganizerApplicationActions();
  const { run, banner } = useRunner();
  const [pending, setPending] = useState<OfferAction>(null);

  const groups = data.slots
    .map((slot) => ({
      slot,
      entries: data.applications
        .filter((a) => a.slotId === slot.id && a.state === "waitlisted")
        .sort((a, b) => (a.waitlistPosition ?? 0) - (b.waitlistPosition ?? 0)),
    }))
    .filter((g) => g.entries.length > 0 || g.slot.offered > 0);

  if (groups.length === 0)
    return (
      <UiEmptyState
        icon={<Hourglass className="w-6 h-6" />}
        title="Aucune liste d'attente"
        description="Les bénévoles peuvent rejoindre la liste d'attente d'un créneau complet. Elle apparaîtra ici."
      />
    );

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info">
        Une place proposée est réservée au bénévole jusqu'à sa réponse : au plus 24 h, et au plus tard au début du
        créneau. Sa participation n'est confirmée que s'il accepte. S'il refuse, il quitte la liste d'attente ; sans
        réponse, la proposition expire et la place redevient libre.
      </Alert>
      {banner}
      {groups.map(({ slot, entries }) => {
        const hasPendingOffer = entries.some((e) => e.offers.some((o) => o.status === "pending"));
        return (
          <Card as="section" key={slot.id} className="flex flex-col gap-3">
            <SlotTitle slot={slot} tz={tz} />
            <CapacityBar slot={slot} />
            <ol className="flex flex-col divide-y divide-gray-100">
              {entries.map((e) => {
                const offer = e.offers[0];
                const open = offer?.status === "pending" ? offer : null;
                const canOffer = !readOnly && !open && slot.free > 0 && slot.status !== "cancelled";
                return (
                  <li key={e.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sm font-semibold text-sky-800">
                        {e.waitlistPosition}
                      </span>
                      <div className="flex flex-col gap-1">
                        <VolunteerLine app={e} eventId={data.event.id} slot={slot} karmaMax={data.karmaScale.max} />
                        <p className="text-xs text-ink-muted">En attente depuis le {dateTime(e.waitlistedAt ?? e.createdAt, tz)}</p>
                        {offer && (
                          <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                            <Badge tone={OFFER_STATUS_META[offer.status].tone}>{OFFER_STATUS_META[offer.status].label}</Badge>
                            {open
                              ? `réservée jusqu'au ${dateTime(open.expires_at, tz)}`
                              : `le ${dateTime(offer.responded_at ?? offer.expires_at, tz)}`}
                          </p>
                        )}
                        {offer?.status === "expired" && !open && (
                          <p className="text-xs text-ink-muted">
                            Sans réponse : cette personne n'est plus proposée automatiquement, vous pouvez la relancer.
                          </p>
                        )}
                      </div>
                    </div>
                    {!readOnly && (
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        {open ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Undo2 className="w-4 h-4" />}
                            onClick={() => setPending({ kind: "cancel", app: e, offerId: open.id })}
                          >
                            Retirer la proposition
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            icon={<Send className="w-4 h-4" />}
                            disabled={!canOffer}
                            title={slot.free === 0 ? "Aucune place libre sur ce créneau" : undefined}
                            onClick={() => setPending({ kind: "offer", app: e, slot })}
                          >
                            Proposer la place
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger-soft"
                          icon={<UserMinus className="w-4 h-4" />}
                          onClick={() => setPending({ kind: "remove", app: e })}
                        >
                          Retirer de la liste
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {!readOnly && slot.free === 0 && entries.length > 0 && !hasPendingOffer && (
              <p className="text-xs text-ink-muted">Aucune place libre : une place pourra être proposée dès qu'elle se libère.</p>
            )}
          </Card>
        );
      })}

      <ConfirmDialog
        isOpen={pending?.kind === "offer"}
        title="Proposer la place ?"
        message={
          pending?.kind === "offer" &&
          `La place sera réservée à ${pending.app.volunteer.name} pendant 24 h au plus (jusqu'au début du créneau au plus tard). Sa mission ne sera confirmée qu'après son acceptation.`
        }
        confirmLabel="Proposer la place"
        loading={actions.offerSeat.isPending}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          if (pending?.kind !== "offer") return;
          const { app, slot } = pending;
          setPending(null);
          await run(
            () => actions.offerSeat.mutateAsync({ slotId: slot.id, applicationId: app.id }),
            `Place proposée à ${app.volunteer.name}.`,
          );
        }}
      />
      <ConfirmDialog
        isOpen={pending?.kind === "cancel"}
        title="Retirer la proposition ?"
        message="La place redevient libre. Le bénévole reste dans la liste d'attente à son rang."
        confirmLabel="Retirer la proposition"
        tone="danger"
        loading={actions.cancelOffer.isPending}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          if (pending?.kind !== "cancel") return;
          const { offerId } = pending;
          setPending(null);
          await run(() => actions.cancelOffer.mutateAsync(offerId), "Proposition retirée : la place est de nouveau libre.");
        }}
      />
      {pending?.kind === "remove" && (
        <NoteModal
          title="Retirer de la liste d'attente ?"
          subtitle={pending.app.volunteer.name}
          intro="La candidature est refusée : le bénévole perd son rang ; une proposition en cours lui est retirée."
          label="Motif communiqué au bénévole (facultatif)"
          confirmLabel="Retirer de la liste"
          loading={actions.decide.isPending}
          onClose={() => setPending(null)}
          onConfirm={async (note) => {
            const { app } = pending;
            setPending(null);
            await run(
              () => actions.decide.mutateAsync({ id: app.id, decision: "deny", note }),
              `${app.volunteer.name} a été retiré(e) de la liste d'attente.`,
            );
          }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// Désistements
// ---------------------------------------------------------------------------------------------

type WithdrawalFilter = "review" | "late" | "early" | "all";

export const WithdrawalsPanel = ({
  withdrawals,
  tz,
  readOnly,
}: {
  withdrawals: ManagedWithdrawal[];
  tz: string;
  readOnly: boolean;
}) => {
  const { run, banner } = useRunner();
  const [filter, setFilter] = useState<WithdrawalFilter>(
    withdrawals.some((w) => w.status === "pending_review") ? "review" : "all",
  );
  const [reviewing, setReviewing] = useState<ManagedWithdrawal | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);

  const match: Record<WithdrawalFilter, (w: ManagedWithdrawal) => boolean> = {
    review: (w) => w.status === "pending_review",
    late: (w) => w.late,
    early: (w) => !w.late,
    all: () => true,
  };
  const shown = withdrawals.filter(match[filter]);

  const download = async (w: ManagedWithdrawal) => {
    setDownloading(w.id);
    try {
      await run(
        () => ApplicationApi.downloadAttachment(w.id, w.attachment!.file_name).catch((e) => {
          throw getApiErrorStatus(e) === 409
            ? new Error(SCANNING_MESSAGE)
            : getApiErrorStatus(e) === 410
              ? new Error(
                  getApiErrorCode(e) === "ATTACHMENT_INFECTED" || getApiErrorCode(e) === "ATTACHMENT_SCAN_FAILED"
                    ? getApiErrorMessage(e, "Ce justificatif a été refusé par l'analyse antivirus.")
                    : "Ce justificatif a été supprimé (durée de conservation écoulée).",
                )
            : getApiErrorStatus(e) === 403
              ? new Error("Vous n'avez pas accès à ce justificatif.")
              : e;
        }),
        "Justificatif téléchargé.",
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <FilterChips
        label="Désistements"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "review", label: "À examiner", count: withdrawals.filter(match.review).length },
          { value: "late", label: "Tardifs (≤ 48 h)", count: withdrawals.filter(match.late).length },
          { value: "early", label: "Anticipés", count: withdrawals.filter(match.early).length },
          { value: "all", label: "Tous", count: withdrawals.length },
        ]}
      />
      <p className="text-xs text-ink-muted">
        Désistement à plus de 48 h : libre, sans examen. À 48 h ou moins : vous indiquez si le motif est justifié et si
        une pénalité de karma pourra s'appliquer. Aucun score n'est calculé à ce stade. Les justificatifs sont privés et
        supprimés automatiquement (30 jours au plus après votre décision).
      </p>
      {banner}
      {shown.length === 0 ? (
        <UiEmptyState
          icon={<UserMinus className="w-6 h-6" />}
          title="Aucun désistement"
          description={filter === "review" ? "Aucun désistement tardif en attente d'examen." : "Aucun désistement pour ce filtre."}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((w) => {
            const meta = WITHDRAWAL_STATUS_META[w.status];
            return (
              <Card as="li" key={w.id} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-ink">{w.volunteer.name}</span>
                    <span className="text-sm text-ink-muted">
                      {w.slot.task.name} · {formatSlot(w.slot.start, w.slot.end, tz)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge tone={w.late ? "warning" : "neutral"}>{w.late ? "Tardif" : "Anticipé"}</Badge>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  Désistement le {dateTime(w.withdrawnAt, tz)}, {w.hoursBefore} h avant le début
                </p>
                {w.reason ? (
                  <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-ink">Motif : « {w.reason} »</p>
                ) : (
                  w.late && <p className="text-sm text-ink-muted">Aucun motif indiqué.</p>
                )}
                {w.attachment && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <FileText className="w-4 h-4 text-ink-muted" aria-hidden="true" />
                    <span className="text-ink">{w.attachment.file_name}</span>
                    {w.attachment.purged_at ? (
                      <span className="text-xs text-ink-muted">supprimé le {formatEventDate(w.attachment.purged_at, tz)}</span>
                    ) : (
                      <>
                        <span className="text-xs text-ink-muted">
                          supprimé automatiquement le {formatEventDate(w.attachment.purge_after, tz)}
                        </span>
                        <ScanStatusBadge status={w.attachment.scan_status} />
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Download className="w-4 h-4" />}
                          loading={downloading === w.id}
                          disabled={!!scanStatusMeta(w.attachment.scan_status)?.blocked}
                          onClick={() => download(w)}
                        >
                          Télécharger
                        </Button>
                      </>
                    )}
                  </div>
                )}
                {w.reviewedAt && (
                  <p className="text-sm text-ink-muted">
                    Examiné le {dateTime(w.reviewedAt, tz)}
                    {w.reviewedBy && ` par ${w.reviewedBy}`} ·{" "}
                    {w.penaltyApplicable ? "pénalité de karma applicable" : "aucune pénalité"}
                    {w.reviewNote && ` · « ${w.reviewNote} »`}
                  </p>
                )}
                {!readOnly && w.status === "pending_review" && (
                  <div>
                    <Button size="sm" onClick={() => setReviewing(w)}>
                      Examiner
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </ul>
      )}
      {reviewing && (
        <ReviewModal
          withdrawal={reviewing}
          tz={tz}
          onClose={() => setReviewing(null)}
          onDone={(text) => run(async () => undefined, text)}
        />
      )}
    </div>
  );
};

const ReviewModal = ({
  withdrawal,
  tz,
  onClose,
  onDone,
}: {
  withdrawal: ManagedWithdrawal;
  tz: string;
  onClose: () => void;
  onDone: (text: string) => void;
}) => {
  const titleId = useId();
  const actions = useOrganizerApplicationActions();
  const [justified, setJustified] = useState<boolean | null>(null);
  const [penalty, setPenalty] = useState(true);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const submit = async () => {
    if (justified === null) return;
    setError("");
    try {
      await actions.reviewWithdrawal.mutateAsync({
        id: withdrawal.id,
        justified,
        penaltyApplicable: justified ? undefined : penalty,
        note: note.trim(),
      });
      onClose();
      onDone(
        justified
          ? "Motif accepté : aucune pénalité."
          : penalty
            ? "Motif non retenu : pénalité de karma applicable (enregistrée, aucun score modifié)."
            : "Motif non retenu, sans pénalité.",
      );
    } catch (e) {
      setError(getApiErrorMessage(e, "La décision n'a pas pu être enregistrée."));
    }
  };

  const busy = actions.reviewWithdrawal.isPending;
  return (
    <Modal isOpen onClose={() => !busy && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title="Examiner le désistement"
        subtitle={`${withdrawal.volunteer.name} · ${withdrawal.slot.task.name} · ${formatSlot(withdrawal.slot.start, withdrawal.slot.end, tz)}`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          Désistement {withdrawal.hoursBefore} h avant le début.{" "}
          {withdrawal.reason ? `Motif : « ${withdrawal.reason} »` : "Aucun motif indiqué."}
          {withdrawal.attachment && !withdrawal.attachment.purged_at && " Un justificatif est joint."}
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Le motif est-il justifié ?</legend>
          {[
            { value: true, label: "Oui, motif justifié (aucune pénalité)" },
            { value: false, label: "Non, motif non justifié" },
          ].map((o) => (
            <label key={String(o.value)} className="flex items-center gap-2 text-sm text-ink">
              <input
                type="radio"
                name="justified"
                className="radio radio-sm"
                checked={justified === o.value}
                onChange={() => setJustified(o.value)}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
        {justified === false && (
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="checkbox checkbox-sm mt-0.5"
              checked={penalty}
              onChange={(e) => setPenalty(e.target.checked)}
            />
            Une pénalité de karma est applicable (décision enregistrée ; aucun score n'est modifié aujourd'hui)
          </label>
        )}
        <label className="text-sm font-medium text-ink">
          Note (facultative, visible par le bénévole)
          <textarea
            className={`${fieldClasses} mt-1 min-h-20 resize-y`}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button fullWidth loading={busy} disabled={justified === null} onClick={submit}>
          Enregistrer la décision
        </Button>
      </ModalFooter>
    </Modal>
  );
};
