import { GoOrganization } from "react-icons/go";
import ListDomain from "../components/ListDomain";
import { useParams } from "react-router";
import { useClubId } from "../services/hooks/use-club.service";
import PageHeader from "../components/Header";

const ProfileClub = () => {
  // Récupération de l'ID du club depuis les paramètres de l'URL
  const { id } = useParams();
  const { data: club, isLoading } = useClubId(Number(id));
  // Vérification du chargement
  if (isLoading) {
    return <div>Chargement...</div>;
  }
  // Vérification de l'existence du club
  if (!club) return null; // gère l'erreur 404 depuis Axios-client

  return (
    <>
      <PageHeader
        title={`Présentation de l'association : ${club.name}`}
        maxWidth="max-w-7xl"
        backButton={{ label: "Retour" }}
      />
      <div className="w-full flex justify-center   mb-6 ">
        <div className="w-full max-w-5xl flex flex-col items-center justify-center p-4 text-center shadow-xl rounded-sm bg-green-200">
          <div className="inline-flex justify-center shadow-lg rounded-sm mb-6 max-h-72 sm:max-h-96 md:max-h-120 lg:max-h-184 ">
            <img
              src={club.medias[0].url}
              alt={club.medias[0].title || club.name}
              title={club.name}
              className="
                max-w-full
                max-h-72 sm:max-h-96 md:max-h-120 lg:max-h-184
                w-auto h-auto
                rounded-sm
                object-contain
              "
            />
          </div>

          {/* Infos principales */}

          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold mb-4 text-black inline-block border-b-2">
            {club.name}
          </h1>
          <p className="text-black mb-4 md:text-xl font-semibold flex items-center justify-center gap-2">
            <GoOrganization />
            Adresse: {club.address.num} {club.address.street},{" "}
            {club.address.city} {club.address.postal_code}
          </p>
          <div className="text-black mb-4 md:text-xl font-semibold flex-col">
            <h2 className="mb-2"> Domaine de l'association : </h2>
            <ListDomain domain={club.domains} displayOne={true} />
          </div>
          <div className="shadow-sm bg-white rounded-sm p-4 text-left  whitespace-pre-line">
            <p className="text-black">{club.description}</p>
          </div>
        </div>
      </div>
    </>
  );
};

export default ProfileClub;
