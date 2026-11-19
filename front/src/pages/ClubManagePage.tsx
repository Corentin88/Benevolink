import { useId, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  Archive,
  ArrowRightLeft,
  ExternalLink,
  LogOut,
  Mail,
  Pencil,
  RotateCcw,
  ShieldAlert,
  UserMinus,
  X,
} from "lucide-react";
import PageHeader from "../components/Header";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import LoadingState from "../components/ui/LoadingState";
import { ClubRoleBadge, ClubStatusBadge, ClubVerifiedBadge } from "../components/ClubBadges";
import ClubManageNav from "../components/club/ClubManageNav";
import { CLUB_ROLE_LABELS } from "../config/clubLabels";
import type { ArchiveBlockingEvent, Club, ClubManager } from "../interfaces/Club";
import {
  useArchiveClub,
  useCancelTransfer,
  useClubId,
  useClubInvitations,
  useClubManagers,
  useInviteManager,
  useReactivateClub,
  useRemoveManager,
  useRequestTransfer,
  useRevokeInvitation,
} from "../services/hooks/use-club.service";
import { getApiErrorData, getApiErrorMessage, getApiErrorStatus } from "../services/utils/api-error";
import { useAuthStore } from "../store/auth.store";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const memberName = (member: Pick<ClubManager, "first_name" | "last_name">) =>
  [member.first_name, member.last_name].filter(Boolean).join(" ") || "Membre sans profil";

const inputClasses =
  "w-full h-10 bg-surface border border-line-strong rounded-xl px-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition disabled:opacity-60 disabled:cursor-not-allowed";

interface SectionProps {
  club: Club;
  suspended: boolean;
}

/**
 * Gestion d'une association : équipe, invitations, transfert de propriété, archivage.
 * Le rôle (propriétaire / gestionnaire) vient toujours de `myRole` (GET /club/:id) ;
 * l'API reste seule juge des droits.
 */
const ClubManagePage = () => {
  const { id } = useParams();
  const clubId = Number(id);
  const { data: club, isLoading, isError } = useClubId(clubId);
  const role = club?.myRole ?? null;
  // Motif de suspension : exposé par GET /club/:id aux membres et aux admins
  const suspensionReason = club?.suspension_reason;

  if (isLoading) {
    return <LoadingState label="Chargement de l'association…" className="min-h-[60vh]" />;
  }

  if (isError || !club) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>Impossible de charger cette association. Rechargez la page ou réessayez plus tard.</Alert>
      </div>
    );
  }

  const suspended = club.status === "suspended";

  return (
    <div className="min-h-full">
      <PageHeader
        title={club.name}
        subtitle="Gestion de l'association"
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: "/mes-associations", label: "Mes associations" }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {role && <ClubRoleBadge role={role} />}
          <ClubStatusBadge status={club.status} />
          {club.verification === "verified" && <ClubVerifiedBadge />}
          <span className="flex flex-wrap gap-x-4 gap-y-1 sm:ml-auto">
            {role && !suspended && (
              <Link
                to={`/club/${club.id}/edit`}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
              >
                <Pencil className="w-4 h-4" aria-hidden="true" />
                Modifier la fiche
              </Link>
            )}
            <Link
              to={`/club/${club.id}`}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Voir la fiche publique
            </Link>
          </span>
        </div>
      </PageHeader>

      <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {!role ? (
          <Alert tone="info" title="Vous ne faites pas partie de l'équipe de cette association">
            Seuls son propriétaire et ses gestionnaires peuvent la gérer.
          </Alert>
        ) : (
          <>
            <ClubManageNav clubId={club.id} />
            {suspended && (
              <Alert tone="error" title="Association suspendue par l'administration">
                {suspensionReason && (
                  <p className="mt-1">
                    <span className="font-medium">Motif :</span> {suspensionReason}
                  </p>
                )}
                <p className="mt-1">
                  Ses événements ne sont plus visibles et les actions de gestion sont désactivées
                  jusqu'à la levée de la suspension.
                </p>
              </Alert>
            )}
            {club.status === "archived" && (
              <Alert tone="warning" title="Association archivée">
                Elle n'est plus visible publiquement. Le propriétaire peut la réactiver dans la zone sensible.
              </Alert>
            )}

            <TeamSection club={club} suspended={suspended} />

            {role === "owner" ? (
              <>
                <InvitationsSection club={club} suspended={suspended} />
                <TransferSection club={club} suspended={suspended} />
                <DangerZone club={club} suspended={suspended} />
              </>
            ) : (
              <p className="text-sm text-ink-muted">
                Seul le propriétaire peut inviter des gestionnaires, transférer la propriété ou archiver l'association.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};

// ───────────────────────────── Équipe ─────────────────────────────

const TeamSection = ({ club, suspended }: SectionProps) => {
  const navigate = useNavigate();
  const currentUserId = useAuthStore((state) => state.user?.id);
  const isOwner = club.myRole === "owner";
  const { data: members = [], isLoading, isError } = useClubManagers(club.id);
  const removeManager = useRemoveManager();
  const [target, setTarget] = useState<ClubManager | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const leaving = target?.userId === currentUserId;

  const confirm = () => {
    if (!target) return;
    setError("");
    setSuccess("");
    removeManager.mutate(
      { clubId: club.id, userId: target.userId },
      {
        onSuccess: () => {
          if (leaving) {
            navigate("/mes-associations", { replace: true });
            return;
          }
          setSuccess(`${memberName(target)} ne fait plus partie de l'équipe.`);
          setTarget(null);
        },
        onError: (err) => {
          setError(getApiErrorMessage(err, "Le retrait a échoué."));
          setTarget(null);
        },
      },
    );
  };

  return (
    <Card as="section" elevated aria-labelledby="team-title">
      <h2 id="team-title" className="text-lg font-semibold text-ink">
        Équipe
      </h2>
      <p className="text-sm text-ink-muted mt-1 mb-4">
        Le propriétaire et les gestionnaires peuvent modifier la fiche et gérer les événements.
      </p>

      {error && <Alert className="mb-3">{error}</Alert>}
      {success && <Alert tone="success" className="mb-3">{success}</Alert>}

      {isLoading ? (
        <LoadingState className="py-8" label="Chargement de l'équipe…" />
      ) : isError ? (
        <Alert>Impossible de charger l'équipe.</Alert>
      ) : (
        <ul className="divide-y divide-line">
          {members.map((member) => {
            const isMe = member.userId === currentUserId;
            return (
              <li key={member.userId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    <span className="truncate">{memberName(member)}</span>
                    {isMe && <span className="text-xs font-normal text-ink-subtle">(vous)</span>}
                    <Badge tone={member.role === "owner" ? "violet" : "info"}>{CLUB_ROLE_LABELS[member.role]}</Badge>
                  </p>
                  <p className="text-xs text-ink-subtle truncate">
                    {member.mail && <>{member.mail} · </>}
                    {member.role === "owner"
                      ? "Propriétaire de l'association"
                      : member.since
                        ? `Gestionnaire depuis le ${formatDate(member.since)}`
                        : "Gestionnaire"}
                  </p>
                </div>
                {member.role === "manager" && isOwner && !isMe && (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    icon={<UserMinus className="w-4 h-4" aria-hidden="true" />}
                    disabled={suspended}
                    onClick={() => setTarget(member)}
                    aria-label={`Retirer ${memberName(member)} de l'équipe`}
                    className="self-start sm:self-auto"
                  >
                    Retirer
                  </Button>
                )}
                {member.role === "manager" && isMe && (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    icon={<LogOut className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setTarget(member)}
                    className="self-start sm:self-auto"
                  >
                    Quitter l'association
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        isOpen={target !== null}
        tone="danger"
        icon={leaving ? <LogOut className="w-5 h-5" /> : <UserMinus className="w-5 h-5" />}
        title={leaving ? "Quitter l'association ?" : `Retirer ${target ? memberName(target) : ""} ?`}
        message={
          leaving
            ? `Vous ne pourrez plus gérer « ${club.name} ». Une nouvelle invitation du propriétaire sera nécessaire pour revenir.`
            : "Cette personne ne pourra plus gérer l'association ni ses événements."
        }
        confirmLabel={leaving ? "Quitter" : "Retirer"}
        loading={removeManager.isPending}
        onConfirm={confirm}
        onCancel={() => setTarget(null)}
      />
    </Card>
  );
};

// ───────────────────────────── Invitations (propriétaire) ─────────────────────────────

const InvitationsSection = ({ club, suspended }: SectionProps) => {
  const mailId = useId();
  const hintId = useId();
  const { data: invitations = [], isLoading, isError } = useClubInvitations(club.id);
  const invite = useInviteManager();
  const revoke = useRevokeInvitation();
  const [mail, setMail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const canInvite = club.status === "active";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    invite.mutate(
      { clubId: club.id, mail: mail.trim() },
      {
        onSuccess: (invitation) => {
          setSuccess(`Invitation envoyée à ${invitation.mail}. Elle expire le ${formatDate(invitation.expires_at)}.`);
          setMail("");
        },
        onError: (err) => setError(getApiErrorMessage(err, "L'invitation n'a pas pu être envoyée.")),
      },
    );
  };

  const revokeInvitation = (invitationId: number) => {
    setError("");
    setSuccess("");
    setRevokingId(invitationId);
    revoke.mutate(
      { clubId: club.id, invitationId },
      {
        onSuccess: () => setSuccess("Invitation révoquée."),
        onError: (err) => setError(getApiErrorMessage(err, "La révocation a échoué.")),
        onSettled: () => setRevokingId(null),
      },
    );
  };

  return (
    <Card as="section" elevated aria-labelledby="invitations-title">
      <h2 id="invitations-title" className="text-lg font-semibold text-ink">
        Inviter un gestionnaire
      </h2>
      <p className="text-sm text-ink-muted mt-1 mb-4">
        La personne invitée retrouve l'invitation dans la page « Invitations » une fois connectée avec cette adresse
        e-mail. Une invitation reste valable 7 jours.
      </p>

      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor={mailId} className="block text-sm font-medium text-ink mb-1">
            Adresse e-mail
          </label>
          <input
            id={mailId}
            type="email"
            required
            maxLength={100}
            autoComplete="off"
            placeholder="prenom.nom@exemple.fr"
            value={mail}
            onChange={(event) => setMail(event.target.value)}
            disabled={!canInvite || suspended}
            aria-describedby={!canInvite ? hintId : undefined}
            className={inputClasses}
          />
        </div>
        <Button
          type="submit"
          loading={invite.isPending}
          disabled={!canInvite || suspended || !mail.trim()}
          icon={<Mail className="w-4 h-4" aria-hidden="true" />}
        >
          Inviter
        </Button>
      </form>
      {!canInvite && (
        <p id={hintId} className="text-xs text-ink-subtle mt-2">
          Les invitations ne sont possibles que pour une association active.
        </p>
      )}

      {error && <Alert className="mt-3">{error}</Alert>}
      {success && <Alert tone="success" className="mt-3">{success}</Alert>}

      <h3 className="text-sm font-semibold text-ink mt-6 mb-2">Invitations en attente</h3>
      {isLoading ? (
        <LoadingState className="py-6" label="Chargement des invitations…" />
      ) : isError ? (
        <Alert>Impossible de charger les invitations.</Alert>
      ) : invitations.length === 0 ? (
        <p className="text-sm text-ink-subtle">Aucune invitation en attente.</p>
      ) : (
        <ul className="divide-y divide-line">
          {invitations.map((invitation) => (
            <li key={invitation.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">{invitation.mail}</p>
                <p className="text-xs text-ink-subtle">
                  Envoyée le {formatDate(invitation.created_at)} · expire le {formatDate(invitation.expires_at)}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                icon={<X className="w-4 h-4" aria-hidden="true" />}
                loading={revokingId === invitation.id}
                disabled={suspended || (revoke.isPending && revokingId !== invitation.id)}
                onClick={() => revokeInvitation(invitation.id)}
                aria-label={`Révoquer l'invitation de ${invitation.mail}`}
                className="self-start sm:self-auto"
              >
                Révoquer
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

// ───────────────────────────── Transfert de propriété (propriétaire) ─────────────────────────────

const TransferSection = ({ club, suspended }: SectionProps) => {
  const selectId = useId();
  const { data: members = [] } = useClubManagers(club.id);
  const managers = members.filter((member) => member.role === "manager");
  const requestTransfer = useRequestTransfer();
  const cancelTransfer = useCancelTransfer();
  const [toUserId, setToUserId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Demande en attente : source de vérité = API (GET /club/:id → pendingTransfer)
  const pending = club.pendingTransfer ?? null;
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const selected = managers.find((member) => String(member.userId) === toUserId);
  const pendingTarget = managers.find((member) => member.userId === pending?.to_user_id);

  const submit = () => {
    if (!selected) return;
    setError("");
    setInfo("");
    requestTransfer.mutate(
      { clubId: club.id, toUserId: selected.userId },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          setToUserId("");
        },
        onError: (err) => {
          setConfirmOpen(false);
          setError(getApiErrorMessage(err, "La demande de transfert a échoué."));
        },
      },
    );
  };

  const cancel = () => {
    setError("");
    setInfo("");
    cancelTransfer.mutate(club.id, {
      onSuccess: () => setInfo("La demande de transfert a été annulée."),
      onError: (err) => setError(getApiErrorMessage(err, "L'annulation a échoué.")),
    });
  };

  return (
    <Card as="section" elevated aria-labelledby="transfer-title">
      <h2 id="transfer-title" className="text-lg font-semibold text-ink">
        Transférer la propriété
      </h2>
      <p className="text-sm text-ink-muted mt-1 mb-4">
        Le gestionnaire choisi doit accepter la demande. Une fois acceptée, il devient propriétaire et vous devenez
        gestionnaire de l'association.
      </p>

      {error && <Alert className="mb-3">{error}</Alert>}
      {info && <Alert tone="success" className="mb-3">{info}</Alert>}

      {pending ? (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface-muted p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink">
            {pendingTarget
              ? `Demande envoyée à ${memberName(pendingTarget)}, en attente de sa réponse.`
              : "Une demande de transfert est en attente de réponse."}
          </p>
          <Button
            size="sm"
            variant="secondary"
            loading={cancelTransfer.isPending}
            onClick={cancel}
            className="self-start sm:self-auto"
          >
            Annuler la demande
          </Button>
        </div>
      ) : managers.length === 0 ? (
        <p className="text-sm text-ink-subtle">
          Invitez d'abord un gestionnaire : seul un gestionnaire peut devenir propriétaire.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor={selectId} className="block text-sm font-medium text-ink mb-1">
                Nouveau propriétaire
              </label>
              <select
                id={selectId}
                value={toUserId}
                onChange={(event) => setToUserId(event.target.value)}
                disabled={suspended}
                className={inputClasses}
              >
                <option value="">Choisir un gestionnaire…</option>
                {managers.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {memberName(member)}
                    {member.mail ? ` (${member.mail})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button
              disabled={!selected || suspended}
              icon={<ArrowRightLeft className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setConfirmOpen(true)}
            >
              Proposer le transfert
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        icon={<ArrowRightLeft className="w-5 h-5" />}
        title="Proposer le transfert de propriété ?"
        message={
          selected
            ? `${memberName(selected)} deviendra propriétaire de « ${club.name} » après acceptation. Vous resterez gestionnaire.`
            : undefined
        }
        confirmLabel="Envoyer la demande"
        loading={requestTransfer.isPending}
        onConfirm={submit}
        onCancel={() => setConfirmOpen(false)}
      />
    </Card>
  );
};

// ───────────────────────────── Zone sensible (propriétaire) ─────────────────────────────

const DangerZone = ({ club, suspended }: SectionProps) => {
  const archive = useArchiveClub();
  const reactivate = useReactivateClub();
  const [dialog, setDialog] = useState<"archive" | "reactivate" | null>(null);
  const [error, setError] = useState("");
  const [blockingEvents, setBlockingEvents] = useState<ArchiveBlockingEvent[]>([]);
  const [success, setSuccess] = useState("");

  const confirmArchive = () => {
    setError("");
    setSuccess("");
    setBlockingEvents([]);
    archive.mutate(club.id, {
      onSuccess: () => {
        setDialog(null);
        setSuccess("L'association est archivée.");
      },
      onError: (err) => {
        setDialog(null);
        setError(getApiErrorMessage(err, "L'archivage a échoué."));
        if (getApiErrorStatus(err) === 409) {
          setBlockingEvents(getApiErrorData<{ events?: ArchiveBlockingEvent[] }>(err)?.events ?? []);
        }
      },
    });
  };

  const confirmReactivate = () => {
    setError("");
    setSuccess("");
    reactivate.mutate(club.id, {
      onSuccess: () => {
        setDialog(null);
        setSuccess("L'association est de nouveau active.");
      },
      onError: (err) => {
        setDialog(null);
        setError(getApiErrorMessage(err, "La réactivation a échoué."));
      },
    });
  };

  return (
    <Card as="section" elevated aria-labelledby="danger-title" className="border-red-200!">
      <h2 id="danger-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
        <ShieldAlert className="w-5 h-5 text-red-600" aria-hidden="true" />
        Zone sensible
      </h2>

      {error && (
        <Alert className="mt-3">
          <p>{error}</p>
          {blockingEvents.length > 0 && (
            <ul className="mt-2 list-disc pl-5 space-y-1">
              {blockingEvents.map((event) => (
                <li key={event.id}>
                  <Link to={`/event/${event.id}`} className="font-medium underline hover:no-underline">
                    {event.name}
                  </Link>{" "}
                  — {formatDate(event.start)}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {success && <Alert tone="success" className="mt-3">{success}</Alert>}

      {suspended ? (
        <p className="text-sm text-ink-muted mt-2">
          L'association est suspendue : seule l'administration de Bénévolink peut lever la suspension.
        </p>
      ) : club.status === "archived" ? (
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-muted">
            Réactivez l'association pour la rendre de nouveau visible et publier des événements.
          </p>
          <Button
            icon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setDialog("reactivate")}
            className="self-start sm:self-auto shrink-0"
          >
            Réactiver
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-muted">
            L'archivage masque l'association et ses événements du public. Il est impossible tant que des événements
            publiés sont à venir. Vous pourrez la réactiver.
          </p>
          <Button
            variant="danger-soft"
            icon={<Archive className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setDialog("archive")}
            className="self-start sm:self-auto shrink-0"
          >
            Archiver
          </Button>
        </div>
      )}

      <ConfirmDialog
        isOpen={dialog === "archive"}
        tone="danger"
        icon={<Archive className="w-5 h-5" />}
        title={`Archiver « ${club.name} » ?`}
        message="L'association ne sera plus visible publiquement et ne pourra plus publier d'événements. Vous pourrez la réactiver à tout moment."
        confirmLabel="Archiver"
        loading={archive.isPending}
        onConfirm={confirmArchive}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        isOpen={dialog === "reactivate"}
        icon={<RotateCcw className="w-5 h-5" />}
        title={`Réactiver « ${club.name} » ?`}
        message="L'association redeviendra visible publiquement."
        confirmLabel="Réactiver"
        loading={reactivate.isPending}
        onConfirm={confirmReactivate}
        onCancel={() => setDialog(null)}
      />
    </Card>
  );
};

export default ClubManagePage;
