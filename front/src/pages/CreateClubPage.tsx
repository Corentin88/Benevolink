import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { Check, Save } from "lucide-react";
import type { CreateClubForm } from "../interfaces/CreateClubForm";
import DomainSelector from "../components/DomainSelector";
import ImageUpload from "../components/ImageUpload";
import AddressForm, { Address_Rules } from "../components/AddressForm";
import PageHeader from "../components/Header";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import LoadingState from "../components/ui/LoadingState";
import EmailNotVerifiedAlert from "../components/EmailNotVerifiedAlert";
import { useCreateClub, useUpdateClub, useClubId } from "../services/hooks/use-club.service";
import { getApiErrorMessage, isEmailNotVerifiedError } from "../services/utils/api-error";
import { useAuthStore } from "../store/auth.store";

const LIST_PATH = "/mes-associations";

const fieldClasses =
  "w-full bg-surface border border-line-strong rounded-xl p-2.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition";

/**
 * Création (/club/create) et modification (/club/:id/edit) d'une association.
 * La visibilité n'est plus un champ du formulaire : elle découle du statut
 * de l'association (active / archivée / suspendue), géré côté API.
 */
const CreateClubPage = () => {
  const params = useParams();
  const navigate = useNavigate();

  const clubId = params.id ? Number(params.id) : null;
  const isEdit = clubId !== null;
  const { data: club, isLoading: isLoadingClub, isError: isClubError } = useClubId(clubId ?? 0);
  const createClub = useCreateClub();
  const updateClub = useUpdateClub();
  const [submitError, setSubmitError] = useState("");
  // 403 EMAIL_NOT_VERIFIED reçu à la création : explication + renvoi de l'e-mail au lieu d'une erreur générique
  const [verificationRequired, setVerificationRequired] = useState(false);
  const emailNotVerified = useAuthStore((state) => state.user?.emailVerified === false);
  const setEmailVerified = useAuthStore((state) => state.setEmailVerified);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
    reset,
  } = useForm<CreateClubForm>({
    mode: "onChange",
    defaultValues: {
      domains: [],
    },
  });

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
    setSubmitError("");
    setVerificationRequired(false);
    // mediaUrl (champ du formulaire) → media (tableau attendu par l'API)
    const { mediaUrl, ...rest } = data;
    const payload: CreateClubForm = {
      ...rest,
      media: mediaUrl ? [mediaUrl] : undefined,
    };
    try {
      if (clubId) {
        await updateClub.mutateAsync({ id: clubId, payload });
      } else {
        await createClub.mutateAsync(payload);
      }
      navigate(LIST_PATH);
    } catch (error) {
      if (!isEdit && isEmailNotVerifiedError(error)) {
        setVerificationRequired(true);
        setEmailVerified(false); // session éventuellement périmée : affiche aussi le bandeau
        return;
      }
      setSubmitError(
        getApiErrorMessage(
          error,
          isEdit ? "La modification de l'association a échoué." : "La création de l'association a échoué.",
        ),
      );
    }
  };

  const title = isEdit ? "Modifier l'association" : "Créer une association";

  // Mode édition : seuls le propriétaire et les gestionnaires peuvent modifier (contrôlé par l'API)
  let blocker: string | null = null;
  if (isEdit && club) {
    if (!club.myRole) blocker = "Vous ne faites pas partie de l'équipe de cette association : modification impossible.";
    else if (club.status === "suspended") blocker = "Cette association est suspendue : sa fiche ne peut pas être modifiée.";
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          isEdit && club
            ? club.name
            : "Présentez votre association pour publier des événements et accueillir des bénévoles"
        }
        maxWidth="max-w-6xl"
        backButton={{ fallbackTo: LIST_PATH, label: "Mes associations" }}
      />

      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-6xl mx-auto">
          {isEdit && isLoadingClub ? (
            <LoadingState label="Chargement de l'association…" />
          ) : isEdit && (isClubError || !club) ? (
            <Alert>Impossible de charger cette association. Réessayez plus tard.</Alert>
          ) : blocker ? (
            <Alert>{blocker}</Alert>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-8">
              {/* Création seulement : la modification d'une association existante n'est pas concernée */}
              {!isEdit && emailNotVerified && !verificationRequired && (
                <EmailNotVerifiedAlert action="créer une association" />
              )}

              <div className="flex flex-col lg:flex-row gap-8">
                {/* Informations générales */}
                <section
                  aria-labelledby="club-general"
                  className="flex-1 flex flex-col gap-6 bg-surface border border-line rounded-2xl shadow-card p-4 sm:p-6"
                >
                  <h2 id="club-general" className="text-lg font-semibold text-ink border-b border-line pb-2">
                    Informations générales
                  </h2>

                  <div>
                    <label htmlFor="club-name" className="text-sm font-medium text-ink block mb-1">
                      Nom de l'association <span className="text-red-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="club-name"
                      className={fieldClasses}
                      placeholder="Ex : Les Bénévoles du Cœur"
                      aria-invalid={!!errors.name}
                      aria-describedby={errors.name ? "club-name-error" : undefined}
                      {...register("name", { required: "Le nom est requis" })}
                    />
                    {errors.name && (
                      <span id="club-name-error" className="text-red-700 text-xs mt-1 block">
                        {errors.name.message}
                      </span>
                    )}
                  </div>

                  <div>
                    <label htmlFor="club-description" className="text-sm font-medium text-ink block mb-1">
                      Description <span className="text-red-600" aria-hidden="true">*</span>
                    </label>
                    <textarea
                      id="club-description"
                      className={`${fieldClasses} min-h-32 resize-y`}
                      placeholder="Décrivez votre association, ses missions, ses valeurs…"
                      aria-invalid={!!errors.description}
                      aria-describedby={errors.description ? "club-description-error" : undefined}
                      {...register("description", {
                        required: "La description est requise",
                        minLength: {
                          value: 50,
                          message: "La description doit contenir au moins 50 caractères",
                        },
                      })}
                    />
                    {errors.description && (
                      <span id="club-description-error" className="text-red-700 text-xs mt-1 block">
                        {errors.description.message}
                      </span>
                    )}
                  </div>

                  <DomainSelector watch={watch} setValue={setValue} error={errors.domains?.message} />
                </section>

                {/* Image */}
                <ImageUpload setValue={setValue} initialPreview={club?.medias[0]?.url} />
              </div>

              <AddressForm register={register} errors={errors} requireAddress={Address_Rules.clubOrEvent} />

              {submitError && <Alert>{submitError}</Alert>}
              {verificationRequired && <EmailNotVerifiedAlert action="créer une association" />}

              <div className="flex flex-col-reverse sm:flex-row gap-3 sm:justify-end">
                <Button variant="secondary" size="lg" onClick={() => navigate(LIST_PATH)} disabled={isSubmitting}>
                  Annuler
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  loading={isSubmitting}
                  icon={isEdit ? <Save className="w-4 h-4" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
                >
                  {isEdit ? "Enregistrer les modifications" : "Créer l'association"}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
};

export default CreateClubPage;
