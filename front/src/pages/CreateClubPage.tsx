import { useForm } from "react-hook-form";
import type { CreateClubForm } from "../interfaces/CreateClubForm";
import { useEffect } from "react";
import { useParams, useNavigate } from "react-router";
import DomainSelector from "../components/DomainSelector";
import ImageUpload from "../components/ImageUpload";
import AddressForm, { Address_Rules } from "../components/AddressForm";
import { useState } from "react";
import {
  useCreateClub,
  useUpdateClub,
  useClubId,
} from "../services/hooks/use-club.service";
import { useAuthStore } from "../store/auth.store";
import PageHeader from "../components/Header";

const CreateClubPage = () => {
  const params = useParams();
  const navigate = useNavigate();

  // Déterminer si on est en mode édition
  const clubId = params.id ? Number(params.id) : null;
  // gère l'ouverture de la modale d'ajout d'image
  const [isModalOpen, setIsModalOpen] = useState(false);
  // gère le nom du club créé
  const [createdNameClub, setCreatedNameClub] = useState<string>("");
  // Récupère les données du club en mode édition
  const { data: club } = useClubId(clubId!);
  // Créer ou mettre à jour un club
  const createClub = useCreateClub();
  const updateClub = useUpdateClub();
  // Récupère l'utilisateur connecté
  const user = useAuthStore((state) => state.user);
  // Récupère l'ID de l'organisateur
  const organisatorId = user?.id;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
    reset,
  } = useForm<CreateClubForm>({
    mode: "onChange",
    defaultValues: {
      domains: [],
    },
  });

  useEffect(() => {
  }, [errors]);
  // Remplir le formulaire en mode édition
  useEffect(() => {
    if (club) {
      reset({
        name: club.name,
        description: club.description,
        domains: club.domains,
        address: club.address,
      });
    }
  }, [club, reset]);
  const onSubmit = async (data: CreateClubForm) => {
    // Préparer les données pour l'API
    // destructuration pour enlever mediaUrl
    const { mediaUrl, ...rest } = data;
    // Créer l'objet payload
    const payload = {
      ...rest,
      is_public: true, // Par défaut, le club est public
      media: mediaUrl ? [mediaUrl] : undefined, // Ajouter les médias si présents
    };
    if (clubId) {
      // Mode édition
      await updateClub.mutateAsync({ id: clubId, payload }); // Mettre à jour le club
      navigate(`/Club/list/${user?.id}`);
    } else {
      // Mode création
      await createClub.mutateAsync(payload); // Créer le club
      setCreatedNameClub(data.name); // Stocker le nom du club créé
      setIsModalOpen(true);
      setTimeout(() => {
        setIsModalOpen(false);
        navigate(`/Club/list/${user?.id}`);
      }, 3000);
    }
  };

  return (
    <>
    <PageHeader
        title="Création d'une association"
        subtitle="Créez une nouvelle association pour gérer vos bénévoles"
        maxWidth="max-w-7xl"
        backButton={{
          fallbackTo: "/Club/list/:id",
          label: "Retour à la liste des associations",
        }}
      />
    <div className="bg-gray-50 px-4 py-8">
      <div className="max-w-6xl mx-auto">


        <h1 className="text-3xl md:text-4xl font-bold text-black mb-8">
          {club ? "Modifier l'association" : "Créer une association"}
        </h1>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-8">
          {/* Section principale : Informations générales et Image */}
          <div className="flex flex-col lg:flex-row gap-8">
            {/* Colonne gauche : Informations générales */}
            <div className="flex-1 flex flex-col gap-6 bg-white p-6 rounded-lg shadow">
              <h2 className="text-xl font-semibold text-black border-b pb-2">
                Informations générales
              </h2>

              {/* Nom */}
              <div>
                <label className="text-sm font-medium text-black block mb-1">
                  Nom de l'association <span className="text-red-500">*</span>
                </label>
                <input
                  className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-300"
                  placeholder="Ex: Les Bénévoles du Cœur"
                  {...register("name", { required: "Le nom est requis" })}
                />
                {errors.name && (
                  <span className="text-red-500 text-xs mt-1 block">
                    {errors.name.message}
                  </span>
                )}
              </div>

              {/* Description */}
              <div>
                <label className="text-sm font-medium text-black block mb-1">
                  Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 min-h-32 resize-y placeholder:text-gray-300"
                  placeholder="Décrivez votre association, ses missions, ses valeurs..."
                  {...register("description", {
                    required: "La description est requise",
                    minLength: {
                      value: 50,
                      message:
                        "La description doit contenir au moins 50 caractères",
                    },
                  })}
                />
                {errors.description && (
                  <span className="text-red-500 text-xs mt-1 block">
                    {errors.description.message}
                  </span>
                )}
              </div>

              {/* Domaines */}
              <DomainSelector
                watch={watch}
                setValue={setValue}
                error={errors.domains?.message}
              />
            </div>

            {/* Colonne droite : Image */}
            <ImageUpload
              setValue={setValue}
              initialPreview={club?.medias[0]?.url}
            />
          </div>

          {/* Section Adresse */}
          <AddressForm
            register={register}
            errors={errors}
            requireAddress={Address_Rules.clubOrEvent}
          />

          {/* Boutons d'action */}
          <div className="flex flex-col sm:flex-row gap-4 justify-end">
            <button
              type="button"
              onClick={() => navigate(`/Club/list/${organisatorId}`)}
              className="px-6 py-3 border border-gray-300 rounded-md text-black hover:bg-gray-50 transition"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-6 py-3 bg-green-600 text-white rounded-md hover:bg-green-700 transition font-medium"
            >
              {club ? "Mettre à jour" : "Créer"}
            </button>
          </div>
        </form>
      </div>
      {isModalOpen && (
        <dialog className="modal modal-open">
          <div className="modal-box bg-green-600 text-white text-center">
            <h3 className="text-lg font-bold">Inscription réussie</h3>
            <p className="py-4">
              Il n’y a pas de petits ou grands événements, seulement ceux que{" "}
              <span className="text-xl font-bold text-black">
                {createdNameClub}
              </span>{" "}
              aide à faire rayonner.
            </p>
          </div>
        </dialog>
      )}
    </div>
    </>
  );
};

export default CreateClubPage;
