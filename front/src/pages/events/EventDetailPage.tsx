import { Suspense, lazy, useId, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  History,
  ClipboardList,
  UserCheck,
  ListChecks,
  MessageCircle,
  Star,
  MapPin,
  Pencil,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import BackButton from "../../components/BackButton";
import TaskPublicCard from "../../components/tasks/TaskPublicCard";
import SlotApplyAction from "../../components/applications/SlotApplyAction";
import DemoApplyAction from "../../components/applications/DemoApplyAction";
import { useMyApplications } from "../../services/hooks/use-application.service";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import { EVENT_STATUS_META } from "../../config/eventStatus";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import LoadingState from "../../components/ui/LoadingState";
import Modal from "../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../components/ui/ModalSections";
import { buttonClasses } from "../../components/ui/button.styles";
import type { IEvent } from "../../interfaces/Event";
import {
  useCancelEvent,
  useCloseEvent,
  useDeleteEvent,
  useOneEvent,
  usePublishEvent,
} from "../../services/hooks/use-event.service";
import { useTaskOneEventVolunteer } from "../../services/hooks/use-task.service";
import { getApiErrorData, getApiErrorMessage } from "../../services/utils/api-error";
import { useAuthStore } from "../../store/auth.store";
import EventResponsibilitiesPanel from "../../components/chat/EventResponsibilitiesPanel";
import { useRoomOfEvent } from "../../services/hooks/use-chat.service";
import { canSeeManagement, hasCapability } from "../../utils/event-capabilities";
import Carousel from "../../components/discovery/Carousel";
import EventCard from "../../components/discovery/EventCard";
import EventGallery from "../../components/discovery/EventGallery";
import FavoriteButton from "../../components/discovery/FavoriteButton";
import PracticalInfoList from "../../components/discovery/PracticalInfoList";
import ShareMenu from "../../components/discovery/ShareMenu";
import { useSimilarEvents } from "../../services/hooks/use-discovery.service";
import { formatEventRange, formatEventTime, formatSlot } from "../../utils/event-time";

const MiniMap = lazy(() => import("../../components/discovery/MiniMap"));

type Dialog = "publish" | "delete" | "close" | "cancel" | null;

/** Panneau de l'équipe organisatrice : statut, contrôle de publication et actions. */
const OrganizerPanel = ({ event }: { event: IEvent }) => {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState("");
  const [issues, setIssues] = useState<string[] | null>(null);
  const [notice, setNotice] = useState("");
  const cancelTitleId = useId();
  const publish = usePublishEvent();
  const cancel = useCancelEvent();
  const close = useCloseEvent();
  const remove = useDeleteEvent();

  const status = event.status;
  const can = (capability: Parameters<typeof hasCapability>[1]) => hasCapability(event, capability);
  const room = useRoomOfEvent(event.id);
  const publishIssues = issues ?? event.publishIssues ?? [];
  const isActive = status === "published" || status === "in_progress";
  // Instant de référence figé au montage (rendu pur)
  const [now] = useState(() => Date.now());
  const endReached = !!event.end && new Date(event.end).getTime() <= now;
  const busy = publish.isPending || cancel.isPending || close.isPending || remove.isPending;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setActionError("");
    setNotice("");
    try {
      await action();
      setDialog(null);
      setIssues(null);
      setNotice(success);
    } catch (error) {
      const data = getApiErrorData<{ issues?: string[] }>(error);
      if (data?.issues) setIssues(data.issues);
      setActionError(getApiErrorMessage(error, "L'action a échoué. Réessayez."));
      setDialog(null);
    }
  };

  return (
    <Card as="section" aria-label="Gestion de l'événement" className="flex flex-col gap-4 border-brand-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <EventStatusBadge status={status} />
          <span className="text-sm text-ink-muted">
            {status === "draft" && "Aperçu du brouillon — invisible du public"}
            {status === "published" && "Visible du public, candidatures ouvertes"}
            {status === "in_progress" && "Événement en cours"}
            {status === "end" && "Événement clôturé — historique conservé"}
            {status === "cancelled" && "Événement annulé — historique conservé"}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("edit") && (status === "draft" || isActive) && (
            <Link to={`/event/${event.id}/edit`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              Modifier
            </Link>
          )}
          {can("tasks") && (
            <Link to={`/event/${event.id}/taches`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
              Tâches et créneaux
            </Link>
          )}
          {can("applications") && status !== "draft" && (
            <Link to={`/event/${event.id}/candidatures`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              Candidatures
            </Link>
          )}
          {can("attendance") && (status === "in_progress" || status === "end" || status === "cancelled") && (
            <Link to={`/event/${event.id}/presences`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Participations
            </Link>
          )}
          {can("reviews") && status === "end" && (
            <Link to={`/feedback/${event.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <Star className="w-3.5 h-3.5" aria-hidden="true" />
              Évaluations
            </Link>
          )}
          {room.data && (
            <Link to={`/mes-conversations/${room.data.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Conversation
            </Link>
          )}
          {can("edit") && status === "draft" && (
            <>
              <Button
                size="sm"
                variant="danger-soft"
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => setDialog("delete")}
                disabled={busy}
              >
                Supprimer
              </Button>
              <Button
                size="sm"
                icon={<Send className="w-3.5 h-3.5" />}
                onClick={() => setDialog("publish")}
                disabled={busy || publishIssues.length > 0}
                title={publishIssues.length > 0 ? "Complétez les éléments manquants" : undefined}
              >
                Publier
              </Button>
            </>
          )}
          {can("edit") && isActive && endReached && (
            <Button size="sm" icon={<Flag className="w-3.5 h-3.5" />} onClick={() => setDialog("close")} disabled={busy}>
              Clôturer
            </Button>
          )}
          {can("edit") && isActive && (
            <Button
              size="sm"
              variant="danger-soft"
              icon={<Ban className="w-3.5 h-3.5" />}
              onClick={() => {
                setReason("");
                setDialog("cancel");
              }}
              disabled={busy}
            >
              Annuler l'événement
            </Button>
          )}
        </div>
      </div>

      {notice && <Alert tone="success">{notice}</Alert>}
      {actionError && <Alert>{actionError}</Alert>}

      {can("edit") && status === "draft" &&
        (publishIssues.length > 0 ? (
          <Alert tone="warning" title="À compléter avant publication">
            <ul className="list-disc pl-4 mt-1 space-y-0.5">
              {publishIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </Alert>
        ) : (
          <Alert tone="success">Toutes les informations obligatoires sont renseignées : le brouillon peut être publié.</Alert>
        ))}

      {isActive && (event.activeParticipants ?? 0) > 0 && (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Users className="w-4 h-4" aria-hidden="true" />
          {event.activeParticipants} inscription{(event.activeParticipants ?? 0) > 1 ? "s" : ""} ou candidature
          {(event.activeParticipants ?? 0) > 1 ? "s" : ""} active{(event.activeParticipants ?? 0) > 1 ? "s" : ""}. Un
          changement d'horaire se fait depuis « Tâches et créneaux » et demande la reconfirmation des bénévoles.
        </p>
      )}
      {isActive && (event.pendingReconfirmations ?? 0) > 0 && (
        <Alert tone="warning">
          {event.pendingReconfirmations} reconfirmation{(event.pendingReconfirmations ?? 0) > 1 ? "s" : ""} en attente de
          réponse.{" "}
          <Link to={`/event/${event.id}/taches`} className="font-medium underline">
            Voir les réponses
          </Link>
        </Alert>
      )}
      {isActive && !endReached && (
        <p className="text-xs text-ink-subtle">
          La clôture devient possible après l'heure de fin prévue ; elle est aussi automatique à cette heure.
        </p>
      )}

      <EventResponsibilitiesPanel eventId={event.id} />

      {(event.status_history?.length ?? 0) > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-muted inline-flex items-center gap-2">
            <History className="w-4 h-4" aria-hidden="true" /> Historique des statuts
          </summary>
          <ol className="mt-2 flex flex-col gap-1.5 pl-6">
            {event.status_history!.map((entry, index) => (
              <li key={index} className="text-ink-muted">
                <span className="text-ink">
                  {new Date(entry.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                </span>{" "}
                — {EVENT_STATUS_META[entry.to_status].label}
                {entry.reason ? ` · ${entry.reason}` : ""}
                {entry.user_id === null ? " (automatique)" : ""}
              </li>
            ))}
          </ol>
        </details>
      )}

      <ConfirmDialog
        isOpen={dialog === "publish"}
        title="Publier l'événement ?"
        message="Il deviendra visible de tous et ouvert aux candidatures. Un événement publié ne peut plus être supprimé, seulement annulé."
        confirmLabel="Publier"
        icon={<Send className="w-5 h-5" />}
        loading={publish.isPending}
        onConfirm={() => run(() => publish.mutateAsync(event.id), "Événement publié.")}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        isOpen={dialog === "delete"}
        title="Supprimer ce brouillon ?"
        message="Le brouillon et ses tâches seront définitivement supprimés."
        confirmLabel="Supprimer"
        tone="danger"
        loading={remove.isPending}
        onConfirm={async () => {
          try {
            await remove.mutateAsync(event.id);
            navigate("/mes-evenements", { replace: true });
          } catch (error) {
            setActionError(getApiErrorMessage(error, "La suppression a échoué."));
            setDialog(null);
          }
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        isOpen={dialog === "close"}
        title="Clôturer l'événement ?"
        message="La clôture est définitive : elle ouvre la phase des retours d'expérience."
        confirmLabel="Clôturer"
        icon={<Flag className="w-5 h-5" />}
        loading={close.isPending}
        onConfirm={() => run(() => close.mutateAsync(event.id), "Événement clôturé.")}
        onCancel={() => setDialog(null)}
      />

      <Modal
        isOpen={dialog === "cancel"}
        onClose={() => !cancel.isPending && setDialog(null)}
        labelledBy={cancelTitleId}
        size="lg"
        flush
        dismissible={!cancel.isPending}
      >
        <ModalHeader
          titleId={cancelTitleId}
          title="Annuler l'événement"
          subtitle={event.name}
          onClose={() => setDialog(null)}
        />
        <ModalBody className="flex flex-col gap-4">
          <Alert tone="warning">
            L'annulation est définitive : candidatures, affectations à venir et reconfirmations en attente sont annulées,
            les bénévoles concernés sont informés par e-mail et l'événement est retiré des recherches. L'historique est
            conservé.
          </Alert>
          <div>
            <label htmlFor="cancel-reason" className="text-sm font-medium text-ink block mb-1">
              Motif <span className="text-red-600" aria-hidden="true">*</span>
            </label>
            <textarea
              id="cancel-reason"
              className="w-full bg-surface border border-line-strong rounded-xl p-2.5 text-sm text-ink min-h-28 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30"
              placeholder="Ex : conditions météo défavorables, salle indisponible…"
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-xs text-ink-subtle mt-1">Visible sur la fiche de l'événement. 5 caractères minimum.</p>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={() => setDialog(null)} disabled={cancel.isPending}>
            Retour
          </Button>
          <Button
            variant="danger"
            fullWidth
            loading={cancel.isPending}
            disabled={reason.trim().length < 5}
            onClick={() =>
              run(async () => {
                const result = await cancel.mutateAsync({ id: event.id, reason: reason.trim() });
                return result;
              }, "Événement annulé : engagements à venir annulés et bénévoles informés.")
            }
          >
            Confirmer l'annulation
          </Button>
        </ModalFooter>
      </Modal>
    </Card>
  );
};

/** Fiche d'un événement : vue publique, et vue équipe (aperçu du brouillon, actions). */
const EventDetailPage = () => {
  const user = useAuthStore((state) => state.user);
  const params = useParams();
  const location = useLocation();
  const eventId = params.id ? Number(params.id) : NaN;
  const validId = Number.isInteger(eventId) && eventId > 0;
  const { data: event, isLoading, isError } = useOneEvent(validId ? eventId : 0);
  const { data: myTasks = [] } = useTaskOneEventVolunteer(validId && user ? eventId : 0);
  const { data: mine } = useMyApplications(validId ? eventId : undefined, validId && !!user);
  const roomOfEvent = useRoomOfEvent(validId ? eventId : null, validId && !!user);
  const similar = useSimilarEvents(validId ? eventId : 0, validId);
  const justSaved = (location.state as { saved?: boolean } | null)?.saved;

  if (!validId || isError) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>Cet événement est introuvable ou n'est pas accessible.</Alert>
      </div>
    );
  }
  if (isLoading || !event) return <LoadingState label="Chargement de l'événement…" className="py-10" />;

  const tz = event.timezone;
  const cover = event.media_association[0];
  const address = [event.address?.num, event.address?.street, event.address?.postal_code, event.address?.city]
    .filter(Boolean)
    .join(" ");
  // Tâches dans l'ordre du déroulé : avant, pendant, après, puis par horaire
  const phaseOrder = { before: 0, during: 1, after: 2 } as const;
  // Candidature : bénévole connecté (hors équipe de l'association), événement ouvert
  const acceptingApplications = event.status === "published" || event.status === "in_progress";
  const canApply = !event.demo && !!user && !event.canManage && acceptingApplications;
  const tasks = [...(event.task ?? [])].sort(
    (a, b) => phaseOrder[a.type] - phaseOrder[b.type] || new Date(a.start).getTime() - new Date(b.start).getTime(),
  );

  return (
    <div className="px-4 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <div className="flex">
          <BackButton fallbackTo={canSeeManagement(event) ? "/mes-evenements" : "/"} />
        </div>

        {justSaved && event.canManage && <Alert tone="success">Modifications enregistrées.</Alert>}
        {canSeeManagement(event) && <OrganizerPanel event={event} />}

        {/* Bénévole ou participant sans panneau de gestion : accès à la conversation si elle est accessible */}
        {!canSeeManagement(event) && roomOfEvent.data && (
          <div>
            <Link
              to={`/mes-conversations/${roomOfEvent.data.id}`}
              className={buttonClasses({ variant: "secondary" })}
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              Conversation
            </Link>
          </div>
        )}

        {event.status === "cancelled" && (
          <Alert tone="error" title="Événement annulé">
            {event.cancellation_reason}
          </Alert>
        )}
        {event.status === "end" && !event.canManage && (
          <Alert tone="info">Cet événement est terminé.</Alert>
        )}

        <Card flush as="article">
          {(event.media?.length ?? 0) > 0 ? (
            <EventGallery media={event.media!} name={event.name} />
          ) : (
            <div className="bg-brand-50 h-48 sm:h-72">
              {cover ? (
                <img src={cover.url} alt={cover.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-brand-600">
                  <CalendarDays className="w-12 h-12" aria-hidden="true" />
                </div>
              )}
            </div>
          )}
          <div className="p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {event.demo && <Badge>Démo</Badge>}
              {!event.canManage && event.status !== "published" && <EventStatusBadge status={event.status} />}
              {event.event_domain.map((domain) => (
                <Badge key={domain} tone="brand">
                  {domain}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="text-2xl sm:text-3xl font-bold text-ink min-w-0">{event.name || "Brouillon sans titre"}</h1>
              {event.status !== "draft" && (
                <div className="flex items-center gap-2">
                  <FavoriteButton kind="event" id={event.id} name={event.name} className="bg-gray-50" />
                  <ShareMenu url={`${window.location.origin}/event/${event.id}`} title={event.name} />
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2 text-sm text-ink-muted">
              <span className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
                {formatEventRange(event.start, event.end, tz)}
              </span>
              {event.start && (
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Heure locale ({tz}) · début {formatEventTime(event.start, tz)}
                </span>
              )}
              {address && (
                <span className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {address}
                </span>
              )}
              <span className="flex items-center gap-2">
                <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                {event.numberOfVolunteer} / {event.maxVolunteer} bénévoles
              </span>
            </div>
            <PracticalInfoList info={event.practicalInfo} />
            {event.address?.latitude != null && event.address?.longitude != null && (
              <Suspense fallback={null}>
                <MiniMap lat={Number(event.address.latitude)} lng={Number(event.address.longitude)} label={address} className="h-40 w-full sm:h-48" />
              </Suspense>
            )}
            {event.organization_id && (
              <Link
                to={`/club/${event.organization_id}`}
                className="self-start text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
              >
                Organisé par {event.organization_name}
              </Link>
            )}
            {event.description && (
              <p className="text-ink whitespace-pre-line border-t border-line pt-4">{event.description}</p>
            )}
          </div>
        </Card>

        {(event.media?.length ?? 0) === 0 && event.media_association.length > 1 && (
          <ul className="grid grid-cols-2 sm:grid-cols-4 gap-3" aria-label="Autres images">
            {event.media_association.slice(1).map((img, index) => (
              <li key={`${img.url}-${index}`} className="rounded-xl overflow-hidden border border-line bg-surface">
                <img src={img.url} alt={img.title} className="w-full h-28 object-cover" />
              </li>
            ))}
          </ul>
        )}

        <Card as="section" aria-labelledby="evt-needs" className="flex flex-col gap-4">
          <h2 id="evt-needs" className="text-lg font-semibold text-ink">
            Besoins en bénévoles
          </h2>
          {event.demo && (event.demoApplications ?? 0) > 0 && (
            <p className="text-sm text-ink-muted">
              {event.demoApplications} candidature{event.demoApplications === 1 ? " fictive" : "s fictives"}
            </p>
          )}
          {tasks.length === 0 ? (
            <p className="text-sm text-ink-muted">Aucune tâche définie pour le moment.</p>
          ) : (
            ((["before", "during", "after"] as const).map((phase) => {
              const group = tasks.filter((t) => t.type === phase);
              if (group.length === 0) return null;
              const names = { before: "Avant l'événement", during: "Pendant l'événement", after: "Après l'événement" } as const;
              return (
                <div key={phase} className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-subtle">{names[phase]}</h3>
                  <ul className="flex flex-col gap-3">
                    {group.map((task) => (
                      <TaskPublicCard
                        key={task.id}
                        task={task}
                        timezone={tz}
                        slotAction={
                          event.status === "draft"
                            ? undefined
                            : (slot) => (
                                <div className="flex items-center gap-2">
                                  <FavoriteButton kind="slot" id={slot.id} name={task.name} className="bg-gray-50" />
                                  {canApply && <SlotApplyAction slot={slot} taskName={task.name} timezone={tz} mine={mine} />}
                                  {event.demo && acceptingApplications && <DemoApplyAction slot={slot} taskName={task.name} timezone={tz} />}
                                </div>
                              )
                        }
                      />
                    ))}
                  </ul>
                </div>
              );
            }))
          )}
        </Card>

        {!event.canManage && myTasks.length > 0 && (
          <Card as="section" aria-labelledby="evt-mine" className="flex flex-col gap-3">
            <h2 id="evt-mine" className="text-lg font-semibold text-ink flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-brand-600" aria-hidden="true" /> Vos tâches
            </h2>
            <ul className="flex flex-col gap-2">
              {myTasks.flatMap((task) =>
                task.myAssignments.map((a) => (
                  <li key={a.id} className="text-sm text-ink flex flex-wrap items-center gap-2">
                    <span className="font-medium">{task.name}</span>
                    <span className="text-ink-subtle">
                      {a.slot ? formatSlot(a.slot.start, a.slot.end, tz) : formatEventRange(task.start, task.end, tz)}
                    </span>
                    {a.status === "change_pending" && (
                      <Link to="/mes-reconfirmations" className="inline-flex">
                        <Badge tone="warning">Nouvel horaire à confirmer</Badge>
                      </Link>
                    )}
                    {a.slot?.status === "closed" && <Badge>Inscriptions fermées</Badge>}
                  </li>
                )),
              )}
            </ul>
          </Card>
        )}

        {(similar.data?.length ?? 0) > 0 && (
          <Carousel
            title="Événements similaires"
            items={similar.data!.map((e) => ({ id: e.id, node: <EventCard event={e} /> }))}
            headingLevel="h2"
          />
        )}

        {!user && (event.status === "published" || event.status === "in_progress") && (
          <div className="flex justify-center">
            <Link to="/choose-signup" className={buttonClasses({ variant: "primary", size: "lg" })}>
              <Eye className="w-4 h-4" aria-hidden="true" />
              Devenir bénévole
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default EventDetailPage;
