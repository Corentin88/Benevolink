import { Plus } from "lucide-react";
import { useState } from "react";
import { Navigate, useParams } from "react-router";
import ClubCard from "../components/ClubCard";
import DeleteModal from "../components/DeleteModal";
import EmptyState from "../components/EmptyState";
import {
  useClubByOrganisatorId,
  useDeleteClub,
} from "../services/hooks/use-club.service";
import { useAuthStore } from "../store/auth.store";
import PageHeader from "../components/Header";

const ClubList = () => {
  // const { clubs, deleteClub } = useClubs();
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [clubToDelete, setClubToDelete] = useState<number | null>(null);
  // Récupère l'ID de l'organisateur depuis les paramètres de la route
  const { organisatorId } = useParams();
  // Récupère la liste des clubs de l'organisateur
  const { data: clubList, isLoading } = useClubByOrganisatorId(
    Number(organisatorId),
  );
  // Fonction pour supprimer un club
  const { mutate: deleteClub } = useDeleteClub();

  // on vérifie si l'utilisateur est connecté
  const user = useAuthStore((state) => state.user);

  if (isLoading) {
    return <div>Chargement...</div>;
  }
  // on le redirige vers la page de sa liste de clubs
  if (!clubList && user) {
    return <Navigate to={`/club/list/${user.id}`} />;
  }

  const handleDeleteClick = (clubId: number) => {
    setClubToDelete(clubId);
    setShowDeleteModal(true);
  };

  const confirmDelete = () => {
    if (clubToDelete !== null) {
      deleteClub(clubToDelete);
      setShowDeleteModal(false);
      setClubToDelete(null);
    }
  };

  const cancelDelete = () => {
    setShowDeleteModal(false);
    setClubToDelete(null);
  };

  return (
    <div className="bg-linear-to-b from-green-600/30 via-white/10 to-green-600/40">
      {/* Header */}
      {/* <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <BackButton fallbackTo="/" label="Retour au profil" />
        <div>
          <h1 className="text-3xl md:text-4xl font-bold text-black">
            Mes associations
          </h1>
          <p className="text-gray-600 mt-2">
            Gérez vos associations et créez-en de nouvelles
          </p>
        </div>
        <Link
          to="/Club/create"
          className="flex items-center gap-2 bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 transition font-medium shadow-md"
        >
          <Plus className="w-5 h-5" />
          Créer une association
        </Link>
      </div> */}
      <PageHeader
        title="Mes associations"
        subtitle="Gérez vos associations et créez-en de nouvelles"
        maxWidth="max-w-7xl"
        backButton={{
          fallbackTo: "/",
          label: "Retour au profil",
        }}
        action={{
          label: "Créer une association",
          to: "/Club/create",
          className: "flex items-center justify-center gap-2 bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 transition font-medium shadow-md",
          icon: <Plus className="w-5 h-5" />,
        }}
      />
      <div className="max-w-7xl mx-auto">
        {/* Content */}
        {clubList?.length === 0 ? (
          <EmptyState
            title="Aucune association"
            description="Vous n'avez pas encore créé d'association. Commencez dès maintenant !"
            warningMessage="Pour créer des événements vous devez d'abord créer une association."
            buttonText="Créer ma première association"
            buttonLink="/Club/create"
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 m-2  ">
            {clubList?.map((club) => (
              <ClubCard
                key={club.id}
                club={club}
                onDelete={handleDeleteClick}
              />
            ))}
          </div>
        )}
      </div>

      {/* Delete Modal */}
      <DeleteModal
        isOpen={showDeleteModal}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />
    </div>
  );
};

export default ClubList;
