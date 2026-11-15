import { useState } from "react";
import { Search } from "lucide-react";
import {
  useGetUsers,
  useDeleteUser,
} from "../../../../services/hooks/use-user.service";
import UserPanel from "./UserPanel";
import DeleteModal from "../../../../components/DeleteModal";
import CreateUserModal from "./Createusermodal";

// Labels et styles pour les rôles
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

type RoleFilter = "all" | "volunteer" | "organisator" | "admin";

const UsersPage = () => {
  const { data: users = [], isLoading, refetch: refetchUsers } = useGetUsers();
  const { mutate: deleteUser } = useDeleteUser();
  // Quel user est sélectionné pour le panneau (null = fermé)
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [userToDelete, setUserToDelete] = useState<number | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Filtre par recherche ET par rôle
  const filtered = users.filter((user) => {
    const profil = user.profil;
    const fullName =
      `${profil?.[0]?.first_name ?? ""} ${profil?.[0]?.last_name ?? ""}`.toLowerCase();
    const matchSearch =
      fullName.includes(search.toLowerCase()) ||
      user.mail.toLowerCase().includes(search.toLowerCase());

    const matchRole = roleFilter === "all" || user.role === roleFilter;

    return matchSearch && matchRole;
  });

  const confirmDelete = () => {
    if (!userToDelete) return;
    deleteUser(userToDelete, {
      onSuccess: () => {
        setUserToDelete(null);
        // Ferme le panneau si on supprime le user affiché
        if (selectedUserId === userToDelete) setSelectedUserId(null);
      },
    });
  };

  return (
    // "pr-0 md:pr-[420px]" : sur desktop, laisse de la place pour le panneau
    <div
      className={`transition-all duration-300 ${selectedUserId ? "md:pr-[420px]" : ""}`}
    >
      {/* En-tête */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Utilisateurs</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {users.length} utilisateur{users.length > 1 ? "s" : ""} au total
          </p>
        </div>
        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-green-700 transition"
        >
          + Créer un compte
        </button>
      </div>

      {/* Recherche */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          placeholder="Rechercher par nom ou email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      {/* Filtre par rôle */}
      <div className="flex gap-2 mb-4">
        {(["all", "volunteer", "organisator", "admin"] as RoleFilter[]).map(
          (role) => (
            <button
              key={role}
              onClick={() => setRoleFilter(role)}
              className={`
              px-3 py-1.5 rounded-lg text-xs font-medium border transition
              ${
                roleFilter === role
                  ? "bg-gray-900 text-white border-gray-900"
                  : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
              }
            `}
            >
              {role === "all" ? "Tous" : ROLE_LABELS[role]}
              {/* Compteur par rôle */}
              <span className="ml-1.5 opacity-60">
                {role === "all"
                  ? users.length
                  : users.filter((u) => u.role === role).length}
              </span>
            </button>
          ),
        )}
      </div>

      {/* Liste */}
      {isLoading ? (
        <div className="text-sm text-gray-400 text-center py-8">
          Chargement…
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-sm text-gray-400 py-8 text-center border border-dashed border-gray-200 rounded-lg">
          Aucun utilisateur trouvé
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map((user) => {
            const profil = user.profil;
            const profilData = profil?.[0];
            const isSelected = selectedUserId === user.id;

            return (
              <li
                key={user.id}
                // Clic sur la ligne → ouvre le panneau
                onClick={() => setSelectedUserId(isSelected ? null : user.id)}
                className={`
                  flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition
                  ${
                    isSelected
                      ? "bg-green-50 border-green-300"
                      : "bg-white border-gray-100 hover:border-gray-300"
                  }
                `}
              >
                {/* Avatar */}
                <img
                  src={
                    profilData?.profil_picture ??
                    "https://static.vecteezy.com/ti/vecteur-libre/p1/2583163-don-charity-volunteer-help-social-avatar-heart-in-thest-silhouette-style-icon-gratuit-vectoriel.jpg"
                  }
                  className="w-9 h-9 rounded-full object-cover border shrink-0"
                />

                {/* Nom + email */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {profilData
                      ? `${profilData.first_name} ${profilData.last_name}`
                      : "Sans profil"}
                  </p>
                  <p className="text-xs text-gray-400 truncate">{user.mail}</p>
                </div>

                {/* Badge rôle */}
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${ROLE_STYLES[user.role]}`}
                >
                  {ROLE_LABELS[user.role]}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Panneau latéral — unique, en dehors de la liste */}
      <UserPanel
        userId={selectedUserId}
        onClose={() => setSelectedUserId(null)}
        onDelete={() => {
          // TODO: Implémenter la logique de suppression
          setSelectedUserId(null);
          refetchUsers();
        }}
      />

      {/* Modale de suppression */}
      <DeleteModal
        isOpen={!!userToDelete}
        title="Supprimer l'utilisateur"
        message="Êtes-vous sûr ? Cette action est irréversible et supprimera toutes ses données."
        onConfirm={confirmDelete}
        onCancel={() => setUserToDelete(null)}
      />
      {isCreateModalOpen && (
        <CreateUserModal
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={() => {
            setIsCreateModalOpen(false);
            refetchUsers(); // recharge la liste automatiquement
          }}
        />
      )}
    </div>
  );
};

export default UsersPage;
