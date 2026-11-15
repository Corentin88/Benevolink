import { X, Mail, Phone, MapPin, Building2, CalendarDays } from "lucide-react";
import {
  useGetUserDetails,
  useUpdateUserRole,
  useDeleteUser,           // ← on utilise le hook au lieu de ProfileApi.deleteUser
} from "../../../../services/hooks/use-user.service";
import { useState } from "react";
import EditUserModal from "./Editusermodal";
import DeleteModal from "../../../../components/DeleteModal";
import { usePagination } from "../../../../services/hooks/use-pagination"; // ← nouveau hook
import PaginationButtons from "../shared/Paginationbuttons";                        // ← nouveau composant

// Styles et labels pour les badges de rôle
const ROLE_STYLES = {
  admin: "bg-red-100 text-red-700",
  organisator: "bg-blue-100 text-blue-700",
  volunteer: "bg-green-100 text-green-700",
};

const ROLE_LABELS = {
  admin: "Admin",
  organisator: "Organisateur",
  volunteer: "Bénévole",
};

// Onglets disponibles selon le rôle de l'utilisateur
// Un bénévole a des événements et des feedbacks
// Un organisateur a des événements et des associations
const ROLE_FILTERS: Record<string, ItemFilter[]> = {
  volunteer: ["events", "feedbacks"],
  organisator: ["events", "organisations"],
};

const ITEM_LABELS: Record<ItemFilter, string> = {
  events: "Événements",
  feedbacks: "Feedbacks",
  organisations: "Associations",
  tasks: "Tâches",
};

type ItemFilter = "events" | "feedbacks" | "organisations" | "tasks";

interface UserPanelProps {
  userId: number | null; // null = panneau fermé
  onClose: () => void;
  onDelete: () => void;
}

const UserPanel = ({ userId, onClose, onDelete }: UserPanelProps) => {
  const { data: user, isLoading, refetch } = useGetUserDetails(userId);
  const { mutate: updateRole } = useUpdateUserRole();
  const { mutate: deleteUser } = useDeleteUser(); // ← hook au lieu de ProfileApi

  const [itemFilter, setItemFilter] = useState<ItemFilter>("events");
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  // Quand on change d'utilisateur, on remet les onglets à zéro
  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    setItemFilter("events");
  }

  // ─── Pagination pour chaque onglet via le hook usePagination ─────────────
  // Avant : 3 blocs useState + slice copiés-collés. Maintenant : 3 appels au hook.

  const eventsPagination = usePagination(user?.task_assign ?? [], 5);
  const feedbacksPagination = usePagination(user?.feedback_organization ?? [], 5);
  const orgsPagination = usePagination(user?.organization ?? [], 5);

  // ─── Suppression via hook (plus de ProfileApi.deleteUser) ────────────────
  const handleDelete = () => {
    if (!user) return;
    deleteUser(user.id, {
      onSuccess: () => {
        setIsDeleteModalOpen(false);
        onDelete(); // remonte l'événement pour que UsersPage rafraîchisse la liste
      },
    });
  };

  return (
    <>
      {/* Fond semi-transparent derrière le panneau */}
      {userId && (
        <div className="fixed inset-0 bg-black/20 z-40" onClick={onClose} />
      )}

      {/* Panneau latéral — slide depuis la droite */}
      <div
        className={`
          fixed top-0 right-0 h-full w-full max-w-md bg-white shadow-2xl z-50
          transform transition-transform duration-300 ease-in-out overflow-y-auto
          ${userId ? "translate-x-0" : "translate-x-full"}
        `}
      >
        {/* En-tête du panneau */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
          <h2 className="text-base font-semibold text-gray-900">
            Détail utilisateur
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded hover:bg-gray-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenu */}
        <div className="p-5 space-y-6">
          {isLoading && (
            <div className="text-sm text-gray-400 text-center py-8">
              Chargement…
            </div>
          )}

          {user && (
            <>
              {/* ── Section identité ─────────────────────────────────── */}
              <section>
                <div className="flex items-center gap-4 mb-4">
                  <img
                    src={
                      user.profil?.[0]?.profil_picture ??
                      "https://static.vecteezy.com/ti/vecteur-libre/p1/2583163-don-charity-volunteer-help-social-avatar-heart-in-thest-silhouette-style-icon-gratuit-vectoriel.jpg"
                    }
                    className="w-14 h-14 rounded-full object-cover border"
                    alt="Photo de profil"
                  />
                  <div>
                    <p className="font-semibold text-gray-900">
                      {user.profil?.[0]?.first_name} {user.profil?.[0]?.last_name}
                    </p>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${ROLE_STYLES[user.role]}`}>
                      {ROLE_LABELS[user.role]}
                    </span>
                  </div>
                </div>

                {/* Infos de contact */}
                <div className="space-y-2 text-sm text-gray-600">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                    <span>{user.mail}</span>
                  </div>
                  {user.profil?.[0]?.phone_number && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                      <span>{user.profil[0].phone_number}</span>
                    </div>
                  )}
                  {user.profil?.[0]?.address?.city && (
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
                      <span>
                        {user.profil[0].address?.city}
                        {user.profil[0].address?.postal_code &&
                          ` (${user.profil[0].address.postal_code})`}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-gray-400 shrink-0" />
                    <span>
                      Inscrit le{" "}
                      {new Date(user.created_at).toLocaleDateString("fr-FR")}
                    </span>
                  </div>
                </div>

                {/* Boutons d'action */}
                <div className="flex gap-2 mt-4">
                  <button
                    className="bg-green-500 text-white px-4 py-2 rounded-lg text-sm"
                    onClick={() => setIsEditModalOpen(true)}
                  >
                    Éditer
                  </button>
                  <button
                    className="bg-red-500 text-white px-4 py-2 rounded-lg text-sm"
                    onClick={() => setIsDeleteModalOpen(true)}
                  >
                    Supprimer
                  </button>
                </div>
              </section>

              <hr className="border-gray-100" />

              {/* ── Section changement de rôle ───────────────────────── */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                  Rôle
                </h3>
                <div className="flex gap-2">
                  {(["volunteer", "organisator", "admin"] as const).map((role) => (
                    <button
                      key={role}
                      onClick={() => updateRole({ id: user.id, role })}
                      className={`
                        flex-1 py-2 rounded-lg text-xs font-medium border transition
                        ${
                          user.role === role
                            ? `${ROLE_STYLES[role]} border-transparent`
                            : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                        }
                      `}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  ))}
                </div>
              </section>

              <hr className="border-gray-100" />

              {/* ── Sélecteur d'onglet (selon le rôle) ──────────────── */}
              <div className="flex gap-2">
                {(ROLE_FILTERS[user.role] ?? []).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setItemFilter(filter)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                      itemFilter === filter
                        ? "bg-green-600 text-white"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {ITEM_LABELS[filter]}
                  </button>
                ))}
              </div>

              {/* ── Onglet : Événements ──────────────────────────────── */}
              {itemFilter === "events" && (
                <section>
                  {/* Événements participés (bénévole) */}
                  {user.task_assign?.length > 0 && (
                    <>
                      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                        Événements participés ({user.task_assign.length})
                      </h3>
                      <ul className="space-y-2">
                        {eventsPagination.paginatedItems.map((assign, index) => (
                          <li key={index} className="bg-gray-50 rounded-lg px-3 py-2">
                            <p className="text-sm font-medium text-gray-800">
                              {assign.task.event.name}
                            </p>
                            <p className="text-xs text-gray-400">
                              Tâche : {assign.task.name} ·{" "}
                              {new Date(assign.task.event.start).toLocaleDateString("fr-FR")}
                            </p>
                          </li>
                        ))}
                      </ul>
                      {/* PaginationButtons remplace le bloc Array.from répété */}
                      <PaginationButtons
                        page={eventsPagination.page}
                        totalPages={eventsPagination.totalPages}
                        onPageChange={eventsPagination.setPage}
                      />
                    </>
                  )}

                  {/* Événements créés (organisateur) */}
                  {user.organization?.length > 0 && (
                    <>
                      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3 mt-4">
                        Événements créés ({user.organization.length})
                      </h3>
                      <ul className="space-y-2">
                        {orgsPagination.paginatedItems.map((org, index) => (
                          <li key={index} className="bg-gray-50 rounded-lg px-3 py-2">
                            <div className="flex justify-between">
                              <p className="text-sm font-medium text-gray-800">
                                {org.event[0]?.name}{" "}
                                <span className="text-xs text-gray-400">{org.name}</span>
                              </p>
                              <p className="text-xs text-gray-400">
                                {org._count?.event} tâche{org._count?.event > 1 ? "s" : ""}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <PaginationButtons
                        page={orgsPagination.page}
                        totalPages={orgsPagination.totalPages}
                        onPageChange={orgsPagination.setPage}
                      />
                    </>
                  )}

                  {/* Aucune activité */}
                  {!user.task_assign?.length && !user.organization?.length && (
                    <p className="text-sm text-gray-400 text-center py-4">
                      Aucune activité enregistrée
                    </p>
                  )}
                </section>
              )}

              {/* ── Onglet : Associations (organisateur) ─────────────── */}
              {itemFilter === "organisations" && user.organization?.length > 0 && (
                <section>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                    Associations créées ({user.organization.length})
                  </h3>
                  <ul className="space-y-2">
                    {orgsPagination.paginatedItems.map((org) => (
                      <li
                        key={org.id}
                        className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-gray-400" />
                          <span className="text-sm text-gray-800">{org.name}</span>
                        </div>
                        <span className="text-xs text-gray-400">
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
                </section>
              )}

              {/* ── Onglet : Feedbacks (bénévole) ────────────────────── */}
              {itemFilter === "feedbacks" && user.feedback_organization?.length > 0 && (
                <section>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                    Feedbacks reçus ({user.feedback_organization.length})
                  </h3>
                  <ul className="space-y-2">
                    {feedbacksPagination.paginatedItems.map((fb, index) => (
                      <li key={index} className="bg-gray-50 rounded-lg px-3 py-2">
                        <div className="flex items-center justify-between">
                          <p className="text-sm text-gray-800">{fb.task.name}</p>
                          <span
                            className={`text-xs font-medium ${
                              fb.recommendation ? "text-green-600" : "text-gray-400"
                            }`}
                          >
                            {fb.recommendation ? "★ Recommandé" : "Non recommandé"}
                          </span>
                        </div>
                        {fb.description && (
                          <p className="text-xs text-gray-500 mt-1">{fb.description}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                  <PaginationButtons
                    page={feedbacksPagination.page}
                    totalPages={feedbacksPagination.totalPages}
                    onPageChange={feedbacksPagination.setPage}
                  />
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Modales ──────────────────────────────────────────────────────── */}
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

      {isDeleteModalOpen && (
        <DeleteModal
          isOpen={isDeleteModalOpen}
          title="Supprimer le compte"
          message="Êtes-vous sûr ? Cette action est irréversible et supprimera toutes ses données."
          onConfirm={handleDelete}
          onCancel={() => setIsDeleteModalOpen(false)}
        />
      )}
    </>
  );
};

export default UserPanel;
