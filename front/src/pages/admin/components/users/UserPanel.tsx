import { useEffect, useId, useState } from "react";
import { X, Mail, Phone, MapPin, Building2, CalendarDays, Pencil, Trash2, UserRound } from "lucide-react";
import {
  useGetUserDetails,
  useUpdateUserRole,
  useDeleteUser,
} from "../../../../services/hooks/use-user.service";
import EditUserModal from "./Editusermodal";
import DeleteModal from "../../../../components/DeleteModal";
import { usePagination } from "../../../../services/hooks/use-pagination";
import PaginationButtons from "../shared/Paginationbuttons";
import Alert from "../../../../components/ui/Alert";
import Badge from "../../../../components/ui/Badge";
import { getApiErrorMessage } from "../../../../services/utils/api-error";
import Button from "../../../../components/ui/Button";
import LoadingState from "../../../../components/ui/LoadingState";
import FilterChips from "../../../../components/ui/FilterChips";
import { ROLE_LABELS, ROLE_TONES, ROLES } from "../../../../config/roles";
import ReasonDialog from "../../../../components/admin/ReasonDialog";
import { useAccountSuspension, useLiftSuspension } from "../../../../services/hooks/use-chat-admin.service";
import { REASON_MAX, REASON_MIN } from "../../../../utils/chat-moderation";

type ItemFilter = "events" | "feedbacks" | "organisations";

// Onglets disponibles selon le rôle de l'utilisateur
// Compte unique : missions, évaluations et associations possédées pour tout compte non admin
const ROLE_FILTERS: Record<string, ItemFilter[]> = {
  volunteer: ["events", "feedbacks", "organisations"],
};

const ITEM_LABELS: Record<ItemFilter, string> = {
  events: "Événements",
  feedbacks: "Feedbacks",
  organisations: "Associations",
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");

const SubTitle = ({ children }: { children: React.ReactNode }) => (
  <h3 className="text-xs font-semibold text-ink-subtle uppercase tracking-wide mb-3">{children}</h3>
);

interface UserPanelProps {
  userId: number | null; // null = panneau fermé
  onClose: () => void;
  onDelete: () => void;
}

const UserPanel = ({ userId, onClose, onDelete }: UserPanelProps) => {
  const { data: user, isLoading, refetch } = useGetUserDetails(userId);
  const { mutate: updateRole, isPending: isUpdatingRole } = useUpdateUserRole();
  const { mutate: deleteUser, isPending: isDeleting, error: deleteError, reset: resetDelete } = useDeleteUser();
  const titleId = useId();
  // Suspension de compte (7i) : état et levée motivée
  const suspension = useAccountSuspension(userId);
  const lift = useLiftSuspension();
  const [liftOpen, setLiftOpen] = useState(false);

  const [itemFilter, setItemFilter] = useState<ItemFilter>("events");
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const isOpen = userId !== null;

  // Quand on change d'utilisateur, on remet les onglets à zéro
  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    setItemFilter("events");
  }

  // Échap ferme le panneau (sauf si une modale est ouverte par-dessus)
  useEffect(() => {
    if (!isOpen || isEditModalOpen || isDeleteModalOpen || liftOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isEditModalOpen, isDeleteModalOpen, liftOpen, onClose]);

  // Événements créés par un organisateur : à plat, toutes associations confondues
  const createdEvents = (user?.organization ?? []).flatMap((org) =>
    org.event.map((event) => ({ ...event, organizationName: org.name })),
  );

  const eventsPagination = usePagination(user?.task_assign ?? [], 5);
  const createdEventsPagination = usePagination(createdEvents, 5);
  const feedbacksPagination = usePagination(user?.feedback_organization ?? [], 5);
  const orgsPagination = usePagination(user?.organization ?? [], 5);

  const handleDelete = () => {
    if (!user) return;
    deleteUser(user.id, {
      onSuccess: () => {
        setIsDeleteModalOpen(false);
        onDelete(); // remonte l'événement pour que UsersPage rafraîchisse la liste
      },
      // Erreur (ex. événements publiés à venir) affichée dans le panneau
      onError: () => setIsDeleteModalOpen(false),
    });
  };

  const profil = user?.profil?.[0];

  return (
    <>
      {/* Fond semi-transparent derrière le panneau */}
      {isOpen && <div className="fixed inset-0 bg-black/20 z-40" onClick={onClose} aria-hidden="true" />}

      {/* Panneau latéral — glisse depuis la droite */}
      <aside
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        inert={!isOpen}
        className={`fixed top-0 right-0 h-full w-full max-w-md bg-surface shadow-2xl z-50 border-l border-line
          transform transition-transform duration-300 ease-in-out overflow-y-auto ds-motion
          ${isOpen ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line sticky top-0 bg-surface z-10">
          <h2 id={titleId} className="text-base font-semibold text-ink">
            Détail de l'utilisateur
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le détail"
            className="p-1.5 rounded-lg text-ink-subtle hover:text-ink hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {isLoading && <LoadingState className="py-10" />}

          {user && (
            <>
              {/* ── Identité ── */}
              <section>
                <div className="flex items-center gap-4 mb-4">
                  {profil?.profil_picture ? (
                    <img src={profil.profil_picture} className="w-14 h-14 rounded-full object-cover" alt="" />
                  ) : (
                    <span className="w-14 h-14 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center" aria-hidden="true">
                      <UserRound className="w-7 h-7" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink truncate">
                      {profil ? `${profil.first_name} ${profil.last_name}` : "Sans profil"}
                    </p>
                    <Badge tone={ROLE_TONES[user.role]}>{ROLE_LABELS[user.role]}</Badge>
                  </div>
                </div>

                <ul className="space-y-2 text-sm text-ink-muted">
                  <li className="flex items-center gap-2 min-w-0">
                    <Mail className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                    <span className="truncate">{user.mail}</span>
                  </li>
                  {profil?.phone_number && (
                    <li className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                      <span>{profil.phone_number}</span>
                    </li>
                  )}
                  {profil?.address?.city && (
                    <li className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                      <span>
                        {profil.address.city}
                        {profil.address.postal_code && ` (${profil.address.postal_code})`}
                      </span>
                    </li>
                  )}
                  <li className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                    <span>Inscrit le {formatDate(user.created_at)}</span>
                  </li>
                </ul>

                <div className="flex gap-2 mt-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setIsEditModalOpen(true)}
                  >
                    Modifier
                  </Button>
                  {/* Compte administrateur protégé (BL-IDENT-04) : retirer d'abord le rôle */}
                  {user.role !== "admin" && (
                    <Button
                      variant="danger-soft"
                      size="sm"
                      icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => {
                        resetDelete();
                        setIsDeleteModalOpen(true);
                      }}
                    >
                      Supprimer
                    </Button>
                  )}
                </div>
                {user.role === "admin" && (
                  <p className="text-xs text-ink-subtle mt-2">
                    Compte administrateur protégé : retirez le rôle administrateur avant toute suppression.
                  </p>
                )}
                {deleteError && !isDeleteModalOpen && (
                  <Alert className="mt-3">{getApiErrorMessage(deleteError, "La suppression du compte a échoué.")}</Alert>
                )}
              </section>

              <hr className="border-line" />

              {/* ── Rôle ── */}
              <section>
                <SubTitle>Rôle</SubTitle>
                <FilterChips
                  label="Rôle du compte"
                  value={user.role}
                  onChange={(role) => {
                    if (role !== user.role && !isUpdatingRole) updateRole({ id: user.id, role });
                  }}
                  options={ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                />
              </section>

              {suspension.data?.suspended && (
                <>
                  <hr className="border-line" />
                  <section aria-label="Suspension du compte" className="space-y-2">
                    <SubTitle>Suspension</SubTitle>
                    <Badge tone="danger">Suspendu</Badge>
                    <p className="text-xs text-ink-subtle">
                      {suspension.data.since ? `Depuis le ${formatDate(suspension.data.since)}` : "Suspension en cours"}
                      {suspension.data.reason ? ` · ${suspension.data.reason}` : ""}
                    </p>
                    <Button variant="secondary" size="sm" onClick={() => { lift.reset(); setLiftOpen(true); }}>
                      Lever la suspension
                    </Button>
                  </section>
                </>
              )}

              <hr className="border-line" />

              {/* ── Activité ── */}
              {(ROLE_FILTERS[user.role] ?? []).length > 0 && (
                <FilterChips
                  label="Type d'activité"
                  value={itemFilter}
                  onChange={setItemFilter}
                  options={(ROLE_FILTERS[user.role] ?? []).map((filter) => ({
                    value: filter,
                    label: ITEM_LABELS[filter],
                  }))}
                />
              )}

              {itemFilter === "events" && (
                <section>
                  {user.task_assign?.length > 0 && (
                    <>
                      <SubTitle>Événements participés ({user.task_assign.length})</SubTitle>
                      <ul className="space-y-2">
                        {eventsPagination.paginatedItems.map((assign, index) => (
                          <li key={index} className="bg-surface-muted rounded-xl px-3 py-2">
                            <p className="text-sm font-medium text-ink">{assign.task.event.name}</p>
                            <p className="text-xs text-ink-subtle">
                              Tâche : {assign.task.name} · {formatDate(assign.task.event.start)}
                            </p>
                          </li>
                        ))}
                      </ul>
                      <PaginationButtons
                        page={eventsPagination.page}
                        totalPages={eventsPagination.totalPages}
                        onPageChange={eventsPagination.setPage}
                      />
                    </>
                  )}

                  {createdEvents.length > 0 && (
                    <>
                      <SubTitle>Événements créés ({createdEvents.length})</SubTitle>
                      <ul className="space-y-2">
                        {createdEventsPagination.paginatedItems.map((event) => (
                          <li key={event.id} className="bg-surface-muted rounded-xl px-3 py-2">
                            <p className="text-sm font-medium text-ink">{event.name}</p>
                            <p className="text-xs text-ink-subtle">
                              {event.organizationName} · {formatDate(event.start)}
                            </p>
                          </li>
                        ))}
                      </ul>
                      <PaginationButtons
                        page={createdEventsPagination.page}
                        totalPages={createdEventsPagination.totalPages}
                        onPageChange={createdEventsPagination.setPage}
                      />
                    </>
                  )}

                  {!user.task_assign?.length && createdEvents.length === 0 && (
                    <p className="text-sm text-ink-subtle text-center py-4">Aucune activité enregistrée</p>
                  )}
                </section>
              )}

              {itemFilter === "organisations" && (
                <section>
                  <SubTitle>Associations ({user.organization?.length ?? 0})</SubTitle>
                  {user.organization?.length ? (
                    <>
                      <ul className="space-y-2">
                        {orgsPagination.paginatedItems.map((org) => (
                          <li key={org.id} className="flex items-center justify-between gap-2 bg-surface-muted rounded-xl px-3 py-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <Building2 className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                              <span className="text-sm text-ink truncate">{org.name}</span>
                            </span>
                            <span className="text-xs text-ink-subtle shrink-0">
                              {org._count.event} événement{org._count.event > 1 ? "s" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <PaginationButtons
                        page={orgsPagination.page}
                        totalPages={orgsPagination.totalPages}
                        onPageChange={orgsPagination.setPage}
                      />
                    </>
                  ) : (
                    <p className="text-sm text-ink-subtle text-center py-4">Aucune association</p>
                  )}
                </section>
              )}

              {itemFilter === "feedbacks" && (
                <section>
                  <SubTitle>Feedbacks reçus ({user.feedback_organization?.length ?? 0})</SubTitle>
                  {user.feedback_organization?.length ? (
                    <>
                      <ul className="space-y-2">
                        {feedbacksPagination.paginatedItems.map((fb, index) => (
                          <li key={index} className="bg-surface-muted rounded-xl px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm text-ink">{fb.task.name}</p>
                              <Badge tone={fb.recommendation ? "brand" : "neutral"}>
                                {fb.recommendation ? "★ Recommandé" : "Non recommandé"}
                              </Badge>
                            </div>
                            {fb.description && <p className="text-xs text-ink-muted mt-1">{fb.description}</p>}
                          </li>
                        ))}
                      </ul>
                      <PaginationButtons
                        page={feedbacksPagination.page}
                        totalPages={feedbacksPagination.totalPages}
                        onPageChange={feedbacksPagination.setPage}
                      />
                    </>
                  ) : (
                    <p className="text-sm text-ink-subtle text-center py-4">Aucun feedback</p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </aside>

      {isEditModalOpen && user && (
        <EditUserModal
          user={user}
          onClose={() => setIsEditModalOpen(false)}
          onSuccess={() => {
            setIsEditModalOpen(false);
            refetch(); // recharge les données après modification
          }}
        />
      )}

      {liftOpen && user && (
        <ReasonDialog
          title="Lever la suspension du compte"
          message="Le compte pourra de nouveau se connecter. Le motif est conservé au journal d'administration."
          confirmLabel="Lever la suspension"
          reasonLabel={`Motif (obligatoire, ${REASON_MIN} à ${REASON_MAX} caractères)`}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          loading={lift.isPending}
          error={lift.error ? getApiErrorMessage(lift.error, "La levée a échoué.") : null}
          onConfirm={(reason) => lift.mutate({ userId: user.id, reason }, { onSuccess: () => setLiftOpen(false) })}
          onClose={() => setLiftOpen(false)}
        />
      )}

      <DeleteModal
        isOpen={isDeleteModalOpen}
        title="Supprimer le compte"
        message="Le compte sera anonymisé : données personnelles effacées, connexion impossible, missions et candidatures à venir annulées, associations actives dont il est propriétaire archivées. L'historique passé est conservé sans donnée personnelle. Action irréversible."
        loading={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setIsDeleteModalOpen(false)}
      />
    </>
  );
};

export default UserPanel;
