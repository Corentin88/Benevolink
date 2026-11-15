import { Building2, Plus } from "lucide-react";
import { useState } from "react";
import { Navigate, useParams } from "react-router";
import ClubCard from "../components/ClubCard";
import DeleteModal from "../components/DeleteModal";
import PageHeader from "../components/Header";
import UiEmptyState from "../components/ui/EmptyState";
import LoadingState from "../components/ui/LoadingState";
import { buttonClasses } from "../components/ui/button.styles";
import {
  useClubByOrganisatorId,
  useDeleteClub,
} from "../services/hooks/use-club.service";
import { useAuthStore } from "../store/auth.store";

const ClubList = () => {
  const [clubToDelete, setClubToDelete] = useState<number | null>(null);
  // Récupère l'ID de l'organisateur depuis les paramètres de la route
  const { organisatorId } = useParams();
  // Récupère la liste des clubs de l'organisateur
  const { data: clubList, isLoading } = useClubByOrganisatorId(
    Number(organisatorId),
  );
  // Suppression d'un club (isPending : affiche le spinner dans la confirmation)
  const { mutate: deleteClub, isPending: isDeleting } = useDeleteClub();

  // on vérifie si l'utilisateur est connecté
  const user = useAuthStore((state) => state.user);

  // on le redirige vers la page de sa liste de clubs
  if (!isLoading && !clubList && user) {
    return <Navigate to={`/club/list/${user.id}`} />;
  }

  const confirmDelete = () => {
    if (clubToDelete === null) return;
    // La modale reste ouverte (spinner) jusqu'à la réponse de l'API
    deleteClub(clubToDelete, {
      onSuccess: () => setClubToDelete(null),
    });
  };

  const count = clubList?.length ?? 0;
  const subtitle = isLoading
    ? "Gérez vos associations et créez-en de nouvelles"
    : `${count} association${count > 1 ? "s" : ""} · Gérez vos associations et créez-en de nouvelles`;

  return (
    <div className="min-h-full">
      <PageHeader
        title="Mes associations"
        subtitle={subtitle}
        maxWidth="max-w-7xl"
        backButton={{
          fallbackTo: "/",
          label: "Retour au profil",
        }}
        action={{
          label: "Créer une association",
          to: "/club/create",
          className: buttonClasses({
            variant: "primary",
            size: "lg",
            className: "mt-3 sm:mt-0 shadow-card",
          }),
          icon: <Plus className="w-5 h-5" aria-hidden="true" />,
        }}
      />

      <section
        aria-label="Liste de mes associations"
        className="max-w-7xl mx-auto px-4 py-6 sm:px-6 lg:px-8"
      >
        {isLoading ? (
          <LoadingState label="Chargement de vos associations…" />
        ) : count === 0 ? (
          <div className="max-w-2xl mx-auto">
            <UiEmptyState
              icon={<Building2 className="w-8 h-8" />}
              title="Aucune association"
              description="Vous n'avez pas encore créé d'association. Commencez dès maintenant !"
              hint="Pour créer des événements, vous devez d'abord créer une association."
              action={{
                label: "Créer ma première association",
                to: "/club/create",
                icon: <Plus className="w-5 h-5" aria-hidden="true" />,
              }}
            />
          </div>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {clubList?.map((club) => (
              <li key={club.id}>
                <ClubCard club={club} onDelete={setClubToDelete} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Confirmation de suppression */}
      <DeleteModal
        isOpen={clubToDelete !== null}
        loading={isDeleting}
        onConfirm={confirmDelete}
        onCancel={() => setClubToDelete(null)}
      />
    </div>
  );
};

export default ClubList;
