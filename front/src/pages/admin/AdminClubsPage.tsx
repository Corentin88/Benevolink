import { useId, useState } from "react";
import { Link } from "react-router";
import {
  BadgeCheck,
  BadgeX,
  Ban,
  Building2,
  CalendarDays,
  ExternalLink,
  Mail,
  MapPin,
  RotateCcw,
} from "lucide-react";
import SectionHeader from "../../components/ui/SectionHeader";
import SearchField from "../../components/ui/SearchField";
import FilterChips from "../../components/ui/FilterChips";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Alert from "../../components/ui/Alert";
import Modal from "../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../components/ui/ModalSections";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import LoadingState from "../../components/ui/LoadingState";
import UiEmptyState from "../../components/ui/EmptyState";
import { ClubStatusBadge, ClubVerifiedBadge } from "../../components/ClubBadges";
import type { AdminClubSummary, ClubStatus, ClubVerification } from "../../interfaces/Club";
import {
  useAdminClubs,
  useSetClubVerification,
  useSuspendClub,
  useUnsuspendClub,
} from "../../services/hooks/use-club.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

type StatusFilter = "all" | ClubStatus;
type VerificationFilter = "all" | ClubVerification;

const REASON_MIN = 10;
const REASON_MAX = 2000;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/**
 * Supervision des associations : filtres statut / vérification,
 * vérification interne, suspension (avec motif) et levée de suspension.
 */
const AdminClubsPage = () => {
  const { data: clubs = [], isLoading, isError } = useAdminClubs();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [verification, setVerification] = useState<VerificationFilter>("all");

  const setVerified = useSetClubVerification();
  const unsuspend = useUnsuspendClub();
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [toSuspend, setToSuspend] = useState<AdminClubSummary | null>(null);
  const [toUnsuspend, setToUnsuspend] = useState<AdminClubSummary | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const query = search.trim().toLowerCase();
  const filtered = clubs.filter((club) => {
    const matchStatus = status === "all" || club.status === status;
    const matchVerification = verification === "all" || club.verification === verification;
    const matchSearch =
      !query ||
      club.name.toLowerCase().includes(query) ||
      club.address.city.toLowerCase().includes(query) ||
      club.user.mail.toLowerCase().includes(query);
    return matchStatus && matchVerification && matchSearch;
  });

  const countStatus = (value: ClubStatus) => clubs.filter((club) => club.status === value).length;
  const countVerified = clubs.filter((club) => club.verification === "verified").length;

  const resetMessages = () => {
    setError("");
    setSuccess("");
  };

  const toggleVerification = (club: AdminClubSummary) => {
    resetMessages();
    setVerifyingId(club.id);
    const verified = club.verification !== "verified";
    setVerified.mutate(
      { id: club.id, verified },
      {
        onSuccess: () =>
          setSuccess(verified ? `« ${club.name} » est vérifiée.` : `La vérification de « ${club.name} » est retirée.`),
        onError: (err) => setError(getApiErrorMessage(err, "La mise à jour de la vérification a échoué.")),
        onSettled: () => setVerifyingId(null),
      },
    );
  };

  const confirmUnsuspend = () => {
    if (!toUnsuspend) return;
    resetMessages();
    const club = toUnsuspend;
    unsuspend.mutate(club.id, {
      onSuccess: () => setSuccess(`La suspension de « ${club.name} » est levée.`),
      onError: (err) => setError(getApiErrorMessage(err, "La levée de suspension a échoué.")),
      onSettled: () => setToUnsuspend(null),
    });
  };

  return (
    <>
      <SectionHeader
        title="Associations"
        description={`${clubs.length} association${clubs.length > 1 ? "s" : ""} enregistrée${clubs.length > 1 ? "s" : ""}`}
      />

      <div className="flex flex-col gap-3 mb-5">
        <SearchField
          label="Rechercher une association"
          placeholder="Nom, ville ou e-mail du responsable…"
          value={search}
          onChange={setSearch}
          className="md:max-w-sm w-full"
        />
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <FilterChips
            label="Filtrer par statut"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "Toutes", count: clubs.length },
              { value: "active", label: "Actives", count: countStatus("active") },
              { value: "archived", label: "Archivées", count: countStatus("archived") },
              { value: "suspended", label: "Suspendues", count: countStatus("suspended") },
            ]}
          />
          <FilterChips
            label="Filtrer par vérification"
            value={verification}
            onChange={setVerification}
            options={[
              { value: "all", label: "Toutes vérifications" },
              { value: "verified", label: "Vérifiées", count: countVerified },
              { value: "unverified", label: "Non vérifiées", count: clubs.length - countVerified },
            ]}
          />
        </div>
      </div>

      {error && <Alert className="mb-4">{error}</Alert>}
      {success && <Alert tone="success" className="mb-4">{success}</Alert>}

      {isLoading ? (
        <LoadingState label="Chargement des associations…" />
      ) : isError ? (
        <Alert>Impossible de charger les associations.</Alert>
      ) : filtered.length === 0 ? (
        <UiEmptyState
          icon={<Building2 className="w-8 h-8" />}
          title="Aucune association trouvée"
          description={clubs.length === 0 ? "Aucune association n'a encore été créée." : "Modifiez la recherche ou les filtres."}
        />
      ) : (
        <ul className="grid gap-3">
          {filtered.map((club) => {
            const verified = club.verification === "verified";
            const suspended = club.status === "suspended";
            return (
              <Card as="li" key={club.id} className="flex flex-col gap-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{club.name}</p>
                      <ClubStatusBadge status={club.status} />
                      {verified && <ClubVerifiedBadge />}
                    </div>
                    <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                      <div className="flex items-center gap-1">
                        <dt className="sr-only">Ville</dt>
                        <MapPin className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                        <dd>
                          {club.address.city} ({club.address.postal_code})
                        </dd>
                      </div>
                      <div className="flex items-center gap-1 min-w-0">
                        <dt className="sr-only">Propriétaire</dt>
                        <Mail className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                        <dd className="truncate">{club.user.mail}</dd>
                      </div>
                      <div className="flex items-center gap-1">
                        <dt className="sr-only">Événements</dt>
                        <CalendarDays className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                        <dd>
                          {club._count.event} événement{club._count.event > 1 ? "s" : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="sr-only">Création</dt>
                        <dd>Créée le {formatDate(club.created_at)}</dd>
                      </div>
                    </dl>
                  </div>
                  <Link
                    to={`/club/${club.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline shrink-0"
                  >
                    Voir la fiche
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    <span className="sr-only">de {club.name} (nouvel onglet)</span>
                  </Link>
                </div>

                {suspended && club.suspension_reason && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
                    <span className="font-semibold">Motif de suspension</span>
                    {club.suspended_at && <> (le {formatDate(club.suspended_at)})</>} : {club.suspension_reason}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-3 border-t border-line">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={
                      verified ? (
                        <BadgeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <BadgeCheck className="w-4 h-4" aria-hidden="true" />
                      )
                    }
                    loading={verifyingId === club.id}
                    disabled={setVerified.isPending && verifyingId !== club.id}
                    onClick={() => toggleVerification(club)}
                    aria-label={`${verified ? "Retirer la vérification de" : "Vérifier"} ${club.name}`}
                  >
                    {verified ? "Retirer la vérification" : "Vérifier"}
                  </Button>
                  {suspended ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => setToUnsuspend(club)}
                      aria-label={`Lever la suspension de ${club.name}`}
                    >
                      Lever la suspension
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="danger-soft"
                      icon={<Ban className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => {
                        resetMessages();
                        setToSuspend(club);
                      }}
                      aria-label={`Suspendre ${club.name}`}
                    >
                      Suspendre
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </ul>
      )}

      {toSuspend && (
        <SuspendModal
          club={toSuspend}
          onClose={() => setToSuspend(null)}
          onDone={(name) => {
            setToSuspend(null);
            setSuccess(`« ${name} » est suspendue.`);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={toUnsuspend !== null}
        icon={<RotateCcw className="w-5 h-5" />}
        title={`Lever la suspension de « ${toUnsuspend?.name ?? ""} » ?`}
        message="L'association redeviendra active et visible publiquement."
        confirmLabel="Lever la suspension"
        loading={unsuspend.isPending}
        onConfirm={confirmUnsuspend}
        onCancel={() => setToUnsuspend(null)}
      />
    </>
  );
};

interface SuspendModalProps {
  club: AdminClubSummary;
  onClose: () => void;
  onDone: (name: string) => void;
}

/** Suspension avec motif obligatoire (≥ 10 caractères, transmis au propriétaire). */
const SuspendModal = ({ club, onClose, onDone }: SuspendModalProps) => {
  const titleId = useId();
  const reasonId = useId();
  const helpId = useId();
  const suspend = useSuspendClub();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const length = reason.trim().length;
  const valid = length >= REASON_MIN;

  const submit = () => {
    if (!valid) return;
    setError("");
    suspend.mutate(
      { id: club.id, reason: reason.trim() },
      {
        onSuccess: () => onDone(club.name),
        onError: (err) => setError(getApiErrorMessage(err, "La suspension a échoué.")),
      },
    );
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!suspend.isPending} size="lg" flush>
      <ModalHeader titleId={titleId} title="Suspendre l'association" subtitle={club.name} onClose={onClose} />
      <ModalBody>
        <p className="text-sm text-ink-muted mb-4">
          Une association suspendue n'est plus visible publiquement, ses événements sont masqués et son équipe ne peut
          plus la modifier.
        </p>
        <label htmlFor={reasonId} className="block text-sm font-medium text-ink mb-1">
          Motif de la suspension <span className="text-red-600" aria-hidden="true">*</span>
        </label>
        <textarea
          id={reasonId}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          required
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          rows={4}
          aria-describedby={helpId}
          aria-invalid={length > 0 && !valid}
          data-autofocus
          className="w-full bg-surface border border-line-strong rounded-xl p-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition resize-y"
          placeholder="Expliquez la raison de la suspension…"
        />
        <p id={helpId} className={`mt-1 text-xs ${length > 0 && !valid ? "text-red-700" : "text-ink-subtle"}`}>
          {length} / {REASON_MAX} caractères · {REASON_MIN} minimum. Le motif est visible par l'équipe de l'association.
        </p>
        {error && <Alert className="mt-3">{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={suspend.isPending}>
          Annuler
        </Button>
        <Button
          variant="danger"
          fullWidth
          onClick={submit}
          disabled={!valid}
          loading={suspend.isPending}
          icon={<Ban className="w-4 h-4" aria-hidden="true" />}
        >
          Suspendre
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default AdminClubsPage;
