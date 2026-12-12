import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate, useParams } from "react-router";
import { Building2, Check, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { CreateClubForm } from "../interfaces/CreateClubForm";
import DomainSelector from "../components/DomainSelector";
import ClubImagesSection from "../components/images/ClubImagesSection";
import PendingImageField from "../components/images/PendingImageField";
import { useLeaveWarning } from "../components/images/useLeaveWarning";
import { ImagesApi } from "../services/api/Images.api";
import {
  COVER_MAX_BYTES,
  failureSummary,
  LOGO_MAX_BYTES,
  type FinalizeFailure,
  type PendingImage,
} from "../utils/pending-images";
import AddressForm, { Address_Rules } from "../components/AddressForm";
import PageHeader from "../components/Header";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import LoadingState from "../components/ui/LoadingState";
import EmailNotVerifiedAlert from "../components/EmailNotVerifiedAlert";
import { useCreateClub, useUpdateClub, useClubId } from "../services/hooks/use-club.service";
import { getApiErrorCode, getApiErrorMessage, isEmailNotVerifiedError } from "../services/utils/api-error";
import { uploadErrorMessage } from "../utils/image-src";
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
  const location = useLocation();
  const navState = location.state as { created?: boolean; imageError?: string } | null;
  const justCreated = navState?.created === true;
  const imageError = navState?.imageError ?? "";
  const queryClient = useQueryClient();
  // Création : logo et couverture choisis localement, envoyés juste après la création
  const [logo, setLogo] = useState<PendingImage | null>(null);
  const [cover, setCover] = useState<PendingImage | null>(null);
  const [finalizing, setFinalizing] = useState("");
  useLeaveWarning(Boolean(logo || cover) && !finalizing);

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

  // Arrivée après création (#images) : la section des images est mise en vue
  useEffect(() => {
    if (!isEdit || location.hash !== "#images" || !club) return;
    const section = document.getElementById("images");
    if (!section) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    section.focus({ preventScroll: true });
  }, [isEdit, location.hash, club]);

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
    const payload: CreateClubForm = data;
    try {
      if (clubId) {
        await updateClub.mutateAsync({ id: clubId, payload });
        navigate(LIST_PATH);
      } else {
        // Une seule étape pour l'utilisateur : création, puis envoi des images choisies (routes de
        // l'équipe, droits et antivirus inchangés). Un échec d'image n'annule pas la création.
        const created = await createClub.mutateAsync(payload);
        const failures: FinalizeFailure[] = [];
        for (const [kind, image, label] of [
          ["logo", logo, "Envoi du logo…"],
          ["cover", cover, "Envoi de la couverture…"],
        ] as const) {
          if (!image) continue;
          setFinalizing(label);
          try {
            await ImagesApi.uploadClubImage(created.id, kind, image.file);
          } catch (e) {
            failures.push({
              name: kind === "logo" ? "Logo" : "Couverture",
              message: uploadErrorMessage(getApiErrorCode(e), getApiErrorMessage(e, "envoi impossible")),
            });
          }
        }
        setFinalizing("");
        queryClient.invalidateQueries({ queryKey: ["club"] });
        queryClient.invalidateQueries({ queryKey: ["club-images", created.id] });
        if (failures.length)
          navigate(`/club/${created.id}/edit#images`, {
            replace: true,
            state: { created: true, imageError: failureSummary(failures) },
          });
        else navigate(`/club/${created.id}`, { replace: true, state: { created: true } });
      }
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
              {isEdit && justCreated && imageError && <Alert tone="warning">Association créée. {imageError}</Alert>}
              {isEdit && justCreated && !imageError && (
                <Alert tone="success">Association créée — ajoutez maintenant son logo et sa couverture.</Alert>
              )}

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

                {/* Logo et couverture */}
                <section
                  id="images"
                  tabIndex={-1}
                  aria-labelledby="club-images"
                  className="lg:w-96 flex flex-col gap-4 bg-surface border border-line rounded-2xl shadow-card p-4 sm:p-6 focus-visible:outline-none"
                >
                  <h2 id="club-images" className="text-lg font-semibold text-ink border-b border-line pb-2">
                    Logo et couverture
                  </h2>
                  {isEdit && clubId !== null ? (
                    <ClubImagesSection clubId={clubId} legacy={club?.medias} />
                  ) : (
                    <div className="flex flex-col gap-6" data-cy="club-images-pending">
                      <PendingImageField
                        dataCy="club-logo-pending"
                        title="Logo"
                        description="Image carrée conseillée, affichée sur la fiche et les listes."
                        shape="square"
                        maxBytes={LOGO_MAX_BYTES}
                        value={logo}
                        onChange={setLogo}
                        disabled={isSubmitting}
                        placeholder={<Building2 className="h-10 w-10 text-brand-600" aria-hidden="true" />}
                      />
                      <PendingImageField
                        dataCy="club-cover-pending"
                        title="Couverture"
                        description="Image large affichée en haut de la fiche de l'association."
                        shape="wide"
                        maxBytes={COVER_MAX_BYTES}
                        value={cover}
                        onChange={setCover}
                        disabled={isSubmitting}
                        placeholder={<Building2 className="h-10 w-10 text-brand-600" aria-hidden="true" />}
                      />
                    </div>
                  )}
                </section>
              </div>

              <AddressForm register={register} errors={errors} requireAddress={Address_Rules.clubOrEvent} />

              {submitError && <Alert>{submitError}</Alert>}
              {finalizing && (
                <p role="status" className="text-sm text-ink-muted">
                  Association créée. {finalizing}
                </p>
              )}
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
