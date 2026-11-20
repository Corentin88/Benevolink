import { useId, useState, type ReactNode } from "react";
import { ArrowLeft, Flag, Megaphone, PinOff, ShieldAlert, TriangleAlert } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import LoadingState from "../ui/LoadingState";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import SearchField from "../ui/SearchField";
import { Avatar, FeaturedBadgeChip, PresenceDot, RoleBadge } from "./ChatIdentity";
import MessageItem, { MessageText } from "./MessageItem";
import {
  useAcks,
  useAnnouncements,
  useChatSearch,
  useDebounced,
  useParticipants,
  usePins,
  useUploadRules,
} from "../../services/hooks/use-chat.service";
import { newClientId } from "../../services/chat/use-conversation";
import { useAttachmentUploads } from "../../services/chat/use-attachment-uploads";
import { AttachmentButton, AttachmentTray } from "./AttachmentUploader";
import ReportModal from "./ReportModal";
import { ExcludeDialog, WarnDialog } from "./ModerationDialogs";
import { participantModeration } from "../../utils/chat-moderation";
import { ChatApi } from "../../services/api/Chat.api";
import { getApiErrorMessage } from "../../services/utils/api-error";
import {
  CHAT_BODY_MAX,
  CHAT_PIN_MAX,
  CHAT_TITLE_MAX,
  type ChatMessage,
  type ChatParticipant,
  type ChatPermissions,
  type ChatRole,
} from "../../interfaces/Chat";
import { dateTimeLabel, displayName, experienceLabel, timeLabel } from "../../utils/chat";

interface PanelProps {
  roomId: number;
  onClose: () => void;
}

interface MessagePanelProps extends PanelProps {
  userId: number | null;
  permissions: ChatPermissions;
  myRole: ChatRole | null;
  readOnly: boolean;
  onJumpTo: (id: number) => void;
  onChange: (message: ChatMessage) => void;
  onShowAcks: (message: ChatMessage) => void;
}

export const PanelShell = ({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const titleId = useId();
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="lg" flush>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} />
      <ModalBody className="flex flex-col gap-3">{children}</ModalBody>
      {footer && <ModalFooter>{footer}</ModalFooter>}
    </Modal>
  );
};

export const QueryState = ({
  isLoading,
  error,
  onRetry,
  emptyText,
  isEmpty,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  emptyText: string;
  isEmpty: boolean;
  children: ReactNode;
}) => {
  if (isLoading) return <LoadingState label="Chargement…" className="py-8" />;
  if (error)
    return (
      <Alert>
        <span>{getApiErrorMessage(error, "Impossible de charger cette liste.")} </span>
        <button type="button" className="font-medium underline" onClick={onRetry}>
          Réessayer
        </button>
      </Alert>
    );
  if (isEmpty) return <p className="py-6 text-center text-sm text-ink-muted">{emptyText}</p>;
  return <>{children}</>;
};

// ── Participants ──

export const ParticipantsPanel = ({
  roomId,
  eventId,
  userId,
  myRole,
  permissions,
  onClose,
}: PanelProps & { eventId: number; userId: number | null; myRole: ChatRole | null; permissions: ChatPermissions }) => {
  const [dialog, setDialog] = useState<"warn" | "exclude" | "report" | null>(null);
  const [notice, setNotice] = useState("");
  const [taskId, setTaskId] = useState<number | undefined>(undefined);
  const [detail, setDetail] = useState<ChatParticipant | null>(null);
  const selectId = useId();
  const query = useParticipants(roomId, taskId, true);
  const participants = query.data?.participants ?? [];

  if (detail) {
    return (
      <PanelShell title={displayName(detail)} subtitle="Fiche participant" onClose={onClose}>
        <button
          type="button"
          onClick={() => setDetail(null)}
          className="inline-flex w-fit items-center gap-1 rounded-lg text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Retour aux participants
        </button>
        <div className="flex items-center gap-3">
          <Avatar identity={detail} size="lg" />
          <div className="min-w-0">
            <p className="text-base font-semibold text-ink">{displayName(detail)}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <RoleBadge role={detail.role} />
              <PresenceDot status={detail.presence} withLabel />
            </div>
          </div>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-subtle">Expérience</dt>
            <dd className="text-ink">{experienceLabel(detail.realizedEvents)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-subtle">Karma</dt>
            <dd className="text-ink">{detail.karma}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-ink-subtle">Missions sur cet événement</dt>
            <dd className="text-ink">{detail.missions.length > 0 ? detail.missions.map((m) => m.name).join(", ") : "Aucune mission"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-ink-subtle">Badges mis en avant</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {detail.badges.length > 0 ? (
                detail.badges.map((b) => <FeaturedBadgeChip key={b.code} badge={b} />)
              ) : (
                <span className="text-ink-muted">Aucun badge affiché</span>
              )}
            </dd>
          </div>
        </dl>
        {notice && <Alert tone="success">{notice}</Alert>}
        {(() => {
          const rights = participantModeration(detail, myRole, userId, permissions.moderate, !!permissions.exclude);
          const canReport = permissions.report && detail.userId !== userId;
          if (!rights.warn && !rights.exclude && !canReport) return null;
          return (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3" role="group" aria-label="Actions sur ce participant">
              {rights.warn && (
                <Button size="sm" variant="secondary" icon={<TriangleAlert className="h-3.5 w-3.5" />} onClick={() => setDialog("warn")}>
                  Avertir
                </Button>
              )}
              {rights.exclude && (
                <Button size="sm" variant="danger-soft" icon={<ShieldAlert className="h-3.5 w-3.5" />} onClick={() => setDialog("exclude")}>
                  Exclure de l'événement
                </Button>
              )}
              {canReport && (
                <Button size="sm" variant="ghost" icon={<Flag className="h-3.5 w-3.5" />} onClick={() => setDialog("report")}>
                  Signaler ce comportement
                </Button>
              )}
            </div>
          );
        })()}
        {dialog === "warn" && <WarnDialog roomId={roomId} person={detail} onClose={() => setDialog(null)} onDone={setNotice} />}
        {dialog === "exclude" && <ExcludeDialog eventId={eventId} person={detail} onClose={() => setDialog(null)} onDone={(text) => { setNotice(text); setDetail(null); }} />}
        {dialog === "report" && (
          <ReportModal
            target={{ roomId, targetType: "behavior", userId: detail.userId }}
            title="Signaler ce comportement"
            subtitle={displayName(detail)}
            onClose={() => setDialog(null)}
          />
        )}
      </PanelShell>
    );
  }

  return (
    <PanelShell title="Participants" subtitle={query.data ? `${participants.length} affiché${participants.length > 1 ? "s" : ""}` : undefined} onClose={onClose}>
      {notice && <Alert tone="success">{notice}</Alert>}
      {(query.data?.tasks.length ?? 0) > 0 && (
        <div>
          <label htmlFor={selectId} className="mb-1 block text-xs font-medium text-ink-muted">
            Filtrer par mission
          </label>
          <select
            id={selectId}
            value={taskId ?? ""}
            onChange={(event) => setTaskId(event.target.value ? Number(event.target.value) : undefined)}
            className="h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            <option value="">Toutes les missions</option>
            {query.data?.tasks.map((task) => (
              <option key={task.taskId} value={task.taskId}>
                {task.name} ({task.activeCount})
              </option>
            ))}
          </select>
        </div>
      )}
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={participants.length === 0}
        emptyText="Aucun participant."
      >
        <ul className="flex flex-col gap-1">
          {participants.map((p) => (
            <li key={p.userId}>
              <button
                type="button"
                onClick={() => setDetail(p)}
                className="flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <Avatar identity={p} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-ink">{displayName(p)}</span>
                    <RoleBadge role={p.role} />
                    <PresenceDot status={p.presence} />
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    {p.missions.length > 0 ? p.missions.map((m) => m.name).join(", ") : "Sans mission"} · Karma {p.karma}
                  </span>
                  {p.badges.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {p.badges.slice(0, 3).map((b) => (
                        <FeaturedBadgeChip key={b.code} badge={b} />
                      ))}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </QueryState>
    </PanelShell>
  );
};

// ── Épinglés ──

export const PinsPanel = (props: MessagePanelProps) => {
  const { roomId, onClose, onJumpTo, onChange } = props;
  const queryClient = useQueryClient();
  const query = usePins(roomId, true);
  const [error, setError] = useState("");
  const items = query.data?.items ?? [];

  const unpin = async (message: ChatMessage) => {
    setError("");
    try {
      onChange(await ChatApi.unpin(message.id));
      await query.refetch();
      void queryClient.invalidateQueries({ queryKey: ["chat", "room"] });
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Impossible de désépingler ce message."));
    }
  };

  return (
    <PanelShell title="Messages épinglés" subtitle={`${items.length} sur ${CHAT_PIN_MAX} maximum`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={items.length === 0}
        emptyText="Aucun message épinglé."
      >
        <ul className="flex flex-col gap-3">
          {items.map((message) => (
            <li key={message.id} className="flex flex-col gap-1.5">
              <MessageItem {...props} message={message} highlighted={false} compact onReply={() => undefined} />
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => { onJumpTo(message.id); onClose(); }}>
                  Voir dans la conversation
                </Button>
                {props.permissions.pin && !props.readOnly && (
                  <Button size="sm" variant="ghost" icon={<PinOff className="h-3.5 w-3.5" />} onClick={() => unpin(message)}>
                    Désépingler
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </QueryState>
    </PanelShell>
  );
};

// ── Annonces ──

export const AnnouncementsPanel = (props: MessagePanelProps) => {
  const { roomId, onClose, onJumpTo } = props;
  const queryClient = useQueryClient();
  const query = useAnnouncements(roomId, true);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <PanelShell title="Annonces" subtitle="De la plus récente à la plus ancienne" onClose={onClose}>
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={items.length === 0}
        emptyText="Aucune annonce pour l'instant."
      >
        <ul className="flex flex-col gap-3">
          {items.map((message) => (
            <li key={message.id} className="flex flex-col gap-1.5">
              <MessageItem
                {...props}
                message={message}
                highlighted={false}
                compact
                onReply={() => undefined}
                onChange={(next) => {
                  props.onChange(next);
                  void queryClient.invalidateQueries({ queryKey: ["chat", "announcements"] });
                }}
              />
              <div>
                <Button size="sm" variant="secondary" onClick={() => { onJumpTo(message.id); onClose(); }}>
                  Voir dans la conversation
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {query.hasNextPage && (
          <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Annonces plus anciennes
          </Button>
        )}
      </QueryState>
    </PanelShell>
  );
};

// ── Recherche ──

export const SearchPanel = ({ roomId, onClose, onJumpTo }: PanelProps & { onJumpTo: (id: number) => void }) => {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 350);
  const query = useChatSearch(roomId, q);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const tooShort = q.length < 2;

  return (
    <PanelShell title="Rechercher dans la conversation" onClose={onClose}>
      <SearchField value={text} onChange={setText} label="Rechercher un message" placeholder="2 caractères minimum" />
      {tooShort ? (
        <p className="text-sm text-ink-muted">Saisissez au moins 2 caractères.</p>
      ) : (
        <QueryState
          isLoading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          isEmpty={items.length === 0}
          emptyText="Aucun message trouvé."
        >
          <ul className="flex flex-col gap-2" aria-label="Résultats">
            {items.map((message) => (
              <li key={message.id} className="rounded-xl border border-line p-3">
                <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                  <span className="font-medium text-ink">{displayName(message.author)}</span>
                  <time dateTime={message.createdAt}>{dateTimeLabel(message.createdAt)}</time>
                </p>
                {message.body && <MessageText text={message.body} mentions={message.mentions} />}
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  onClick={() => {
                    onJumpTo(message.id);
                    onClose();
                  }}
                >
                  Voir dans la conversation
                </Button>
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              Résultats suivants
            </Button>
          )}
        </QueryState>
      )}
    </PanelShell>
  );
};

// ── Suivi des lectures d'une annonce (équipe) ──

export const AcksModal = ({ message, onClose }: { message: ChatMessage; onClose: () => void }) => {
  const query = useAcks(message.id);
  const read = query.data?.participants.filter((p) => p.ackedAt) ?? [];
  const unread = query.data?.participants.filter((p) => !p.ackedAt) ?? [];
  return (
    <PanelShell
      title="Suivi des lectures"
      subtitle={message.title ?? undefined}
      onClose={onClose}
    >
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={!query.data || query.data.participants.length === 0}
        emptyText="Aucun destinataire."
      >
        <p className="text-sm text-ink-muted">
          {query.data?.acknowledged} sur {query.data?.total} participant{(query.data?.total ?? 0) > 1 ? "s" : ""} ont confirmé la lecture.
        </p>
        <AckList title="Lu" tone="brand" people={read} />
        <AckList title="Pas encore lu" tone="warning" people={unread} />
      </QueryState>
    </PanelShell>
  );
};

const AckList = ({
  title,
  tone,
  people,
}: {
  title: string;
  tone: "brand" | "warning";
  people: { userId: number; firstName: string | null; lastInitial: string | null; photo: string | null; role: ChatRole; ackedAt: string | null }[];
}) => (
  <section aria-label={title}>
    <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
      <Badge tone={tone}>{title}</Badge>
      <span className="text-xs font-normal text-ink-subtle">{people.length}</span>
    </h3>
    {people.length === 0 ? (
      <p className="text-sm text-ink-muted">Personne.</p>
    ) : (
      <ul className="flex flex-col gap-1">
        {people.map((p) => (
          <li key={p.userId} className="flex items-center gap-2 text-sm">
            <Avatar identity={p} size="sm" />
            <span className="font-medium text-ink">{displayName(p)}</span>
            <RoleBadge role={p.role} />
            {p.ackedAt && <span className="ml-auto text-xs text-ink-subtle">{timeLabel(p.ackedAt)}</span>}
          </li>
        ))}
      </ul>
    )}
  </section>
);

// ── Nouvelle annonce ──

export const AnnouncementForm = ({
  roomId,
  onClose,
  onSent,
}: PanelProps & { onSent: (message: ChatMessage) => void }) => {
  const titleId = useId();
  const fieldTitle = useId();
  const fieldBody = useId();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [requiresAck, setRequiresAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Même identifiant pour tout renvoi de cette annonce (aucun doublon)
  const [clientId] = useState(newClientId);
  const [pickErrors, setPickErrors] = useState<string[]>([]);
  const { quota } = useUploadRules(roomId);
  const uploads = useAttachmentUploads(roomId, quota);

  const valid =
    title.trim().length > 0 &&
    (body.trim().length > 0 || uploads.attachmentIds.length > 0) &&
    body.length <= CHAT_BODY_MAX &&
    uploads.ready;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const message = await ChatApi.announce(roomId, { clientId, title: title.trim(), body: body.trim(), requiresAck,
        attachmentIds: uploads.attachmentIds.length > 0 ? uploads.attachmentIds : undefined,
      });
      uploads.clear();
      onSent({ ...message, mine: true });
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "L'annonce n'a pas pu être publiée."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="lg" flush dismissible={!busy}>
      <ModalHeader titleId={titleId} title="Nouvelle annonce" subtitle="Visible en évidence par tous les participants" onClose={onClose} />
      <ModalBody className="flex flex-col gap-4">
        <div>
          <label htmlFor={fieldTitle} className="mb-1 block text-sm font-medium text-ink">
            Titre
          </label>
          <input
            id={fieldTitle}
            value={title}
            maxLength={CHAT_TITLE_MAX}
            onChange={(event) => setTitle(event.target.value)}
            className="h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <p className="mt-1 text-xs text-ink-subtle">{title.length} / {CHAT_TITLE_MAX}</p>
        </div>
        <div>
          <label htmlFor={fieldBody} className="mb-1 block text-sm font-medium text-ink">
            Contenu
          </label>
          <textarea
            id={fieldBody}
            value={body}
            rows={5}
            onChange={(event) => setBody(event.target.value)}
            className="w-full resize-y rounded-xl border border-line-strong bg-surface p-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <p className={`mt-1 text-xs ${body.length > CHAT_BODY_MAX ? "font-medium text-red-700" : "text-ink-subtle"}`}>
            {body.length} / {CHAT_BODY_MAX}
          </p>
        </div>
        <div>
          <div className="mb-1 flex items-center gap-2">
            <span className="text-sm font-medium text-ink">Pièces jointes</span>
            <AttachmentButton uploads={uploads} quota={quota} disabled={busy} onErrors={setPickErrors} />
          </div>
          <AttachmentTray uploads={uploads} quota={quota} errors={pickErrors} onDismissErrors={() => setPickErrors([])} />
        </div>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={requiresAck}
            onChange={(event) => setRequiresAck(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-brand-600"
          />
          <span>
            Demander une confirmation de lecture
            <span className="block text-xs text-ink-subtle">Chaque participant pourra indiquer « J'ai lu » ; l'équipe voit qui a lu.</span>
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button fullWidth loading={busy} disabled={!valid} icon={<Megaphone className="h-4 w-4" />} onClick={submit}>
          Publier l'annonce
        </Button>
      </ModalFooter>
    </Modal>
  );
};
