import { useState } from "react";
import { ChevronRight, Plus, UserRound } from "lucide-react";
import { useGetUsers } from "../../../../services/hooks/use-user.service";
import UserPanel from "./UserPanel";
import CreateUserModal from "./Createusermodal";
import SectionHeader from "../../../../components/ui/SectionHeader";
import SearchField from "../../../../components/ui/SearchField";
import FilterChips from "../../../../components/ui/FilterChips";
import Button from "../../../../components/ui/Button";
import Badge from "../../../../components/ui/Badge";
import LoadingState from "../../../../components/ui/LoadingState";
import UiEmptyState from "../../../../components/ui/EmptyState";
import { ROLE_LABELS, ROLE_TONES, ROLES, type UserRole } from "../../../../config/roles";

type RoleFilter = "all" | UserRole;

const UsersPage = () => {
  const { data: users = [], isLoading, isError, refetch: refetchUsers } = useGetUsers();
  // Quel user est sélectionné pour le panneau (null = fermé)
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Filtre par recherche ET par rôle
  const query = search.trim().toLowerCase();
  const filtered = users.filter((user) => {
    const profil = user.profil?.[0];
    const fullName = `${profil?.first_name ?? ""} ${profil?.last_name ?? ""}`.toLowerCase();
    const matchSearch = !query || fullName.includes(query) || user.mail.toLowerCase().includes(query);
    const matchRole = roleFilter === "all" || user.role === roleFilter;
    return matchSearch && matchRole;
  });

  return (
    // Sur desktop, laisse de la place pour le panneau latéral ouvert
    <div className={`transition-[padding] duration-300 ${selectedUserId ? "md:pr-[420px]" : ""}`}>
      <SectionHeader
        title="Utilisateurs"
        description={`${users.length} utilisateur${users.length > 1 ? "s" : ""} au total`}
        actions={
          <Button icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setIsCreateModalOpen(true)}>
            Créer un compte
          </Button>
        }
      />

      <div className="flex flex-col gap-3 mb-5">
        <SearchField
          label="Rechercher un utilisateur"
          placeholder="Rechercher par nom ou e-mail…"
          value={search}
          onChange={setSearch}
        />
        <FilterChips
          label="Filtrer par rôle"
          value={roleFilter}
          onChange={setRoleFilter}
          options={[
            { value: "all", label: "Tous", count: users.length },
            ...ROLES.map((role) => ({
              value: role,
              label: ROLE_LABELS[role],
              count: users.filter((u) => u.role === role).length,
            })),
          ]}
        />
      </div>

      {isLoading ? (
        <LoadingState label="Chargement des utilisateurs…" />
      ) : isError ? (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          Impossible de charger les utilisateurs.
        </p>
      ) : filtered.length === 0 ? (
        <UiEmptyState
          icon={<UserRound className="w-8 h-8" />}
          title="Aucun utilisateur trouvé"
          description="Modifiez la recherche ou le filtre de rôle."
        />
      ) : (
        <ul className="space-y-2">
          {filtered.map((user) => {
            const profilData = user.profil?.[0];
            const isSelected = selectedUserId === user.id;
            const name = profilData ? `${profilData.first_name} ${profilData.last_name}` : "Sans profil";

            return (
              <li key={user.id}>
                {/* Ligne cliquable → ouvre le panneau de détail */}
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${name}, ${ROLE_LABELS[user.role]} — afficher le détail`}
                  onClick={() => setSelectedUserId(isSelected ? null : user.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    isSelected
                      ? "bg-brand-50 border-brand-200"
                      : "bg-surface border-line hover:border-line-strong hover:shadow-card"
                  }`}
                >
                  {profilData?.profil_picture ? (
                    <img src={profilData.profil_picture} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
                      <UserRound className="w-5 h-5" />
                    </span>
                  )}

                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-ink truncate">{name}</span>
                    <span className="block text-xs text-ink-subtle truncate">{user.mail}</span>
                  </span>

                  <Badge tone={ROLE_TONES[user.role]}>{ROLE_LABELS[user.role]}</Badge>
                  <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                </button>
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
          setSelectedUserId(null);
          refetchUsers();
        }}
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
