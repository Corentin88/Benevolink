import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Eye, ListChecks, Lock, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import PendingGallery from "../../components/discovery/PendingGallery";
import { useLeaveWarning } from "../../components/images/useLeaveWarning";
import { DiscoveryApi } from "../../services/api/Discovery.api";
import { failureSummary, finalizeGallery, type PendingImage } from "../../utils/pending-images";
import { uploadErrorMessage } from "../../utils/image-src";
import EventManageNav from "../../components/events/EventManageNav";
import PageHeader from "../../components/Header";
import AddressForm, { Address_Rules } from "../../components/AddressForm";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import Button from "../../components/ui/Button";
import Alert from "../../components/ui/Alert";
import LoadingState from "../../components/ui/LoadingState";
import UiEmptyState from "../../components/ui/EmptyState";
import { buttonClasses } from "../../components/ui/button.styles";
import EventGalleryManager from "../../components/discovery/EventGalleryManager";
import PracticalInfoFields from "../../components/discovery/PracticalInfoFields";
import type { PracticalInfo } from "../../interfaces/Discovery";
import { cleanPracticalInfo } from "../../utils/practical-info";
import type { Address } from "../../interfaces/Address";
import type { IEvent } from "../../interfaces/Event";
import type { MyClub } from "../../interfaces/Club";
import type { EventPayload } from "../../services/api/Event.api";
import { useCreateEvent, useOneEvent, usePatchEvent } from "../../services/hooks/use-event.service";
import { useMyClubs } from "../../services/hooks/use-club.service";
import { useGetDomain } from "../../services/hooks/use-domain.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { DEFAULT_EVENT_TIMEZONE, isoToZonedInput, zonedInputToIso } from "../../utils/event-time";

const LIST_PATH = "/mes-evenements";

const fieldClasses =
  "w-full bg-surface border border-line-strong rounded-xl p-2.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition disabled:bg-gray-50 disabled:text-ink-muted";

const sectionClasses = "flex flex-col gap-5 bg-surface border border-line rounded-2xl shadow-card p-4 sm:p-6";

interface EventFormValues {
  organization_id: string;
  name: string;
  description: string;
  start: string;
  end: string;
  address: Address;
}


/** Champs d'adresse acceptés par l'API (sans id ni coordonnées). */
function addressPayload(address: Address): NonNullable<EventPayload["address"]> {
  return {
    num: address.num || undefined,
    street: address.street || undefined,
    city: address.city ?? "",
    postal_code: address.postal_code ?? "",
    country: address.country ?? "",
  };
}

/** Formulaire d'événement, initialisé une fois à partir de l'événement chargé. */
const EventForm = ({ eventId, event, activeClubs }: { eventId: number | null; event?: IEvent; activeClubs: MyClub[] }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const justSaved = (location.state as { saved?: boolean } | null)?.saved === true;
  const navState = location.state as { created?: boolean; imageError?: string; photos?: number } | null;
  const justCreated = navState?.created === true;
  const imageError = navState?.imageError ?? "";
  const queryClient = useQueryClient();
  // Création : galerie préparée localement, envoyée juste après l'enregistrement du brouillon
  const [pendingPhotos, setPendingPhotos] = useState<PendingImage[]>([]);
  const [finalizing, setFinalizing] = useState("");
  useLeaveWarning(pendingPhotos.length > 0 && !finalizing);
  const toPhotos = new URLSearchParams(location.search).get("etape") === "photos";
  const isEdit = eventId !== null;
  const { data: domainList = [] } = useGetDomain();
  const createEvent = useCreateEvent();
  const patchEvent = usePatchEvent(eventId ?? 0);

  // État initial repris de l'événement chargé (le parent remonte le formulaire à chaque rechargement)
  const [domains, setDomains] = useState<string[]>(() =>
    event ? event.event_domain.filter((d) => d !== "Autre" || event.event_domain.length > 1) : [],
  );
  const [practical, setPractical] = useState<PracticalInfo>(() => event?.practicalInfo ?? {});
  const [submitError, setSubmitError] = useState("");

  const timezone = event?.timezone ?? DEFAULT_EVENT_TIMEZONE;
  const status = event?.status ?? "draft";
  const isDraft = status === "draft";
  // En cours : dates figées. Publié : dates modifiables tant que les créneaux restent valides
  // (aucun créneau déplacé) ; le report avec reconfirmation se fait depuis « Tâches et créneaux ».
  const datesLocked = !isDraft && status === "in_progress";
  const hasParticipants = !isDraft && (event?.activeParticipants ?? 0) > 0;

  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EventFormValues>({
    mode: "onSubmit",
    defaultValues: event
      ? {
          organization_id: String(event.organization_id ?? ""),
          name: event.name ?? "",
          description: event.description ?? "",
          start: event.start ? isoToZonedInput(event.start, event.timezone) : "",
          end: event.end ? isoToZonedInput(event.end, event.timezone) : "",
          address: event.address,
        }
      : {
          // Une seule association active : présélection
          organization_id: activeClubs.length === 1 ? String(activeClubs[0].id) : "",
          name: "",
          description: "",
          start: "",
          end: "",
        },
  });

  const onSubmit = async (values: EventFormValues, goToPreview: boolean) => {
    setSubmitError("");
    if (values.start && values.end && values.end <= values.start) {
      setError("end", { message: "La fin doit être postérieure au début" });
      return;
    }
    const payload: EventPayload = {
      name: values.name.trim() || undefined,
      description: values.description.trim() || undefined,
      address: addressPayload(values.address),
      Domain: domains,
      practicalInfo: cleanPracticalInfo(practical) ?? {},
    };
    if (!datesLocked) {
      payload.StartDate = values.start ? zonedInputToIso(values.start, timezone) : undefined;
      payload.EndDate = values.end ? zonedInputToIso(values.end, timezone) : undefined;
    }
    if (isDraft) payload.organization_id = Number(values.organization_id);

    try {
      const saved = isEdit ? await patchEvent.mutateAsync(payload) : await createEvent.mutateAsync(payload);
      if (isEdit) {
        navigate(goToPreview ? `/event/${saved.id}` : `/event/${saved.id}/edit`, { state: { saved: true } });
        return;
      }
      // Création en une seule étape : brouillon, puis photos choisies (route de l'équipe, quotas et
      // antivirus inchangés). Le brouillon reste privé ; un échec de photo n'annule pas la création.
      let imageError = "";
      let photos = 0;
      if (pendingPhotos.length) {
        const result = await finalizeGallery(
          pendingPhotos,
          (file, index) => {
            setFinalizing(`Envoi des photos : ${index + 1}/${pendingPhotos.length}…`);
            return DiscoveryApi.uploadEventMedia(saved.id, file);
          },
          (media, alt) => DiscoveryApi.updateMedia(media.id, alt),
          (e) => uploadErrorMessage(getApiErrorCode(e), getApiErrorMessage(e, "envoi impossible")),
        );
        setFinalizing("");
        photos = result.uploaded;
        imageError = failureSummary(result.failures);
        queryClient.invalidateQueries({ queryKey: ["event-media", saved.id] });
      }
      const target = imageError ? `/event/${saved.id}/edit?etape=photos` : goToPreview ? `/event/${saved.id}` : `/event/${saved.id}/edit`;
      navigate(target, { replace: true, state: { saved: true, created: true, imageError, photos } });
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "L'enregistrement de l'événement a échoué."));
    }
  };

  const toggleDomain = (name: string) =>
    setDomains((current) => (current.includes(name) ? current.filter((d) => d !== name) : [...current, name]));

  const startValue = useWatch({ control, name: "start" });

  // Arrivée après création (?etape=photos) : la galerie est mise en vue et reçoit le focus
  useEffect(() => {
    if (!isEdit || !toPhotos) return;
    const gallery = document.getElementById("photos");
    if (!gallery) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    gallery.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    gallery.focus({ preventScroll: true });
  }, [isEdit, toPhotos]);

  return (
      <form onSubmit={handleSubmit((values) => onSubmit(values, false))} className="flex flex-col gap-6" noValidate>
        {justSaved && !submitError && imageError && <Alert tone="warning">Brouillon enregistré. {imageError}</Alert>}
        {justSaved && !submitError && !imageError && (
          <Alert tone="success">
            {justCreated && isEdit ? (
              <>
                Brouillon enregistré
                {navState?.photos ? ` avec ${navState.photos} photo${navState.photos > 1 ? "s" : ""}` : ""}. Étape suivante :{" "}
                <Link to={`/event/${eventId}/taches`} className="font-medium underline">
                  définir les tâches et créneaux
                </Link>
                .
              </>
            ) : isDraft ? (
              "Brouillon enregistré."
            ) : (
              "Modifications enregistrées."
            )}
          </Alert>
        )}
        {isEdit && event && (
          <div className="flex flex-wrap items-center gap-3">
            <EventStatusBadge status={event.status} />
            <span className="text-sm text-ink-muted">
              {isDraft
                ? "Brouillon : invisible du public tant qu'il n'est pas publié."
                : "Événement publié : les modifications sont visibles immédiatement."}
            </span>
          </div>
        )}

        <section aria-labelledby="evt-general" className={sectionClasses}>
          <h2 id="evt-general" className="text-lg font-semibold text-ink border-b border-line pb-2">
            Informations générales
          </h2>

          <div>
            <label htmlFor="evt-org" className="text-sm font-medium text-ink block mb-1">
              Association <span className="text-red-600" aria-hidden="true">*</span>
            </label>
            {isDraft ? (
              <select
                id="evt-org"
                className={fieldClasses}
                aria-invalid={!!errors.organization_id}
                {...register("organization_id", { required: "Choisissez l'association organisatrice" })}
              >
                <option value="">Choisir une association…</option>
                {activeClubs.map((club) => (
                  <option key={club.id} value={club.id}>
                    {club.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-muted">
                <Lock className="w-4 h-4" aria-hidden="true" />
                {event?.organization_name} — non modifiable après publication
              </p>
            )}
            {errors.organization_id && (
              <span className="text-red-700 text-xs mt-1 block">{errors.organization_id.message}</span>
            )}
          </div>

          <div>
            <label htmlFor="evt-name" className="text-sm font-medium text-ink block mb-1">
              Titre <span className="text-ink-subtle font-normal">(obligatoire pour publier)</span>
            </label>
            <input
              id="evt-name"
              className={fieldClasses}
              placeholder="Ex : Fête de quartier solidaire"
              maxLength={100}
              {...register("name", { maxLength: { value: 100, message: "100 caractères maximum" } })}
            />
            {errors.name && <span className="text-red-700 text-xs mt-1 block">{errors.name.message}</span>}
          </div>

          <div>
            <label htmlFor="evt-description" className="text-sm font-medium text-ink block mb-1">
              Description <span className="text-ink-subtle font-normal">(obligatoire pour publier)</span>
            </label>
            <textarea
              id="evt-description"
              className={`${fieldClasses} min-h-36 resize-y`}
              placeholder="Présentez l'événement, son public, l'ambiance, les informations pratiques…"
              {...register("description")}
            />
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-ink mb-2">Domaines</legend>
            <div className="flex flex-wrap gap-2">
              {domainList.map((domain) => {
                const active = domains.includes(domain.name);
                return (
                  <button
                    key={domain.name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDomain(domain.name)}
                    className={`ds-motion text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                      active
                        ? "bg-brand-100 text-brand-700 border-brand-200"
                        : "bg-surface text-ink-muted border-line-strong hover:text-ink"
                    }`}
                  >
                    {domain.name}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-ink-subtle mt-2">Sans choix, l'événement est classé dans « Autre ».</p>
          </fieldset>
        </section>

        <section aria-labelledby="evt-dates" className={sectionClasses}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
            <h2 id="evt-dates" className="text-lg font-semibold text-ink">
              Dates et horaires
            </h2>
            <span className="text-xs text-ink-subtle">Heure locale : {timezone === "Europe/Paris" ? "heure de Paris" : timezone}</span>
          </div>
          <p id="evt-dates-hint" className="text-xs text-ink-muted">
            Choisissez la date avec l'icône de calendrier ou saisissez-la au clavier (jour, mois, année, heures, minutes).
          </p>
          {datesLocked && (
            <Alert tone="warning">L'événement a commencé : ses dates ne sont plus modifiables.</Alert>
          )}
          {!datesLocked && hasParticipants && (
            <Alert tone="info">
              Des bénévoles sont inscrits. Modifier ici les dates de l'événement ne déplace aucun créneau (les créneaux
              doivent rester dans la nouvelle période). Pour décaler aussi les créneaux et demander la reconfirmation des
              bénévoles, utilisez{" "}
              <Link to={`/event/${eventId}/taches`} className="font-medium underline">
                « Reporter l'événement »
              </Link>
              .
            </Alert>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="evt-start" className="text-sm font-medium text-ink block mb-1">
                Début
              </label>
              <input
                id="evt-start"
                type="datetime-local"
                className={fieldClasses}
                disabled={datesLocked}
                aria-describedby="evt-dates-hint"
                {...register("start")}
              />
            </div>
            <div>
              <label htmlFor="evt-end" className="text-sm font-medium text-ink block mb-1">
                Fin
              </label>
              <input
                id="evt-end"
                type="datetime-local"
                className={fieldClasses}
                disabled={datesLocked}
                min={startValue || undefined}
                aria-invalid={!!errors.end}
                aria-describedby={errors.end ? "evt-end-error evt-dates-hint" : "evt-dates-hint"}
                {...register("end")}
              />
              {errors.end && (
                <span id="evt-end-error" role="alert" className="text-red-700 text-xs mt-1 block">
                  {errors.end.message}
                </span>
              )}
            </div>
          </div>
        </section>

        <AddressForm register={register} errors={errors} requireAddress={Address_Rules.clubOrEvent} />

        <section aria-labelledby="evt-practical" className={sectionClasses}>
          <h2 id="evt-practical" className="text-lg font-semibold text-ink border-b border-line pb-2">
            Informations pratiques
          </h2>
          <PracticalInfoFields value={practical} onChange={setPractical} legend="Ce que les bénévoles doivent savoir (facultatif)" />
        </section>

        {isEdit && eventId !== null ? (
          <EventGalleryManager eventId={eventId} />
        ) : (
          <PendingGallery value={pendingPhotos} onChange={setPendingPhotos} disabled={isSubmitting} />
        )}

        <section aria-labelledby="evt-tasks" className={sectionClasses}>
          <h2 id="evt-tasks" className="text-lg font-semibold text-ink border-b border-line pb-2">
            Tâches et créneaux
          </h2>
          {isEdit && event ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-muted">
                {(event.task?.length ?? 0) === 0
                  ? "Aucune tâche pour le moment : au moins une tâche avec un créneau est nécessaire pour publier."
                  : `${event.task!.length} tâche${event.task!.length > 1 ? "s" : ""} · ${event.maxVolunteer} place${event.maxVolunteer > 1 ? "s" : ""} au total.`}
              </p>
              <Link to={`/event/${eventId}/taches`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                <ListChecks className="w-4 h-4" aria-hidden="true" />
                Gérer les tâches et créneaux
              </Link>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">
              Enregistrez d'abord le brouillon : vous pourrez ensuite définir les tâches, leurs créneaux et leurs capacités.
            </p>
          )}
        </section>

        {submitError && <Alert>{submitError}</Alert>}
        {finalizing && (
          <p role="status" className="text-sm text-ink-muted">
            Brouillon enregistré. {finalizing}
          </p>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <Link to={isEdit ? `/event/${eventId}` : LIST_PATH} className={buttonClasses({ variant: "ghost" })}>
            Annuler
          </Link>
          <Button type="submit" variant="secondary" icon={<Save className="w-4 h-4" />} loading={isSubmitting}>
            {isDraft ? "Enregistrer le brouillon" : "Enregistrer les modifications"}
          </Button>
          <Button
            variant="primary"
            icon={<Eye className="w-4 h-4" />}
            disabled={isSubmitting}
            onClick={handleSubmit((values) => onSubmit(values, true))}
          >
            {isDraft ? "Enregistrer et prévisualiser" : "Enregistrer et voir la fiche"}
          </Button>
        </div>

      </form>
  );
};

/**
 * Création (/event/create) et modification (/event/:id/edit) d'un événement.
 * L'enregistrement produit toujours un brouillon ou conserve le statut : la publication est
 * une action distincte, depuis l'aperçu (BL-EVT-02).
 */
const EventFormPage = () => {
  const params = useParams();
  const eventId = params.id ? Number(params.id) : null;
  const isEdit = eventId !== null;
  const {
    data: event,
    isLoading: isLoadingEvent,
    isError: isEventError,
    dataUpdatedAt,
  } = useOneEvent(eventId ?? 0);
  const { data: myClubs = [], isLoading: isLoadingClubs } = useMyClubs();
  // Associations où l'on peut créer : actives uniquement (l'API renvoie 409 sinon)
  const activeClubs = useMemo(() => myClubs.filter((club) => club.status === "active"), [myClubs]);
  const status = event?.status;

  let content;
  if ((isEdit && isLoadingEvent) || (!isEdit && isLoadingClubs)) {
    content = <LoadingState label="Chargement…" />;
  } else if (isEdit && (isEventError || !event)) {
    content = <Alert>Événement introuvable ou inaccessible.</Alert>;
  } else if (isEdit && event && !event.canManage) {
    content = <Alert>Vous ne gérez pas l'association de cet événement : modification impossible.</Alert>;
  } else if (status === "end" || status === "cancelled") {
    content = (
      <Alert tone="info" title={status === "cancelled" ? "Événement annulé" : "Événement clôturé"}>
        Cet événement n'est plus modifiable ; son historique reste consultable depuis sa fiche.
      </Alert>
    );
  } else if (!isEdit && activeClubs.length === 0) {
    content = (
      <UiEmptyState
        title="Aucune association active"
        description="Un événement est toujours rattaché à une association active dont vous êtes propriétaire ou gestionnaire."
        action={{ label: "Mes associations", to: "/mes-associations" }}
      />
    );
  } else {
    // Remontage à chaque rechargement : identifiants des tâches créées et état serveur à jour
    content = (
      <EventForm key={`${eventId ?? "new"}-${dataUpdatedAt}`} eventId={eventId} event={event} activeClubs={activeClubs} />
    );
  }

  return (
    <>
      <PageHeader
        title={isEdit ? "Modifier l'événement" : "Créer un événement"}
        subtitle={isEdit && event ? event.name || "Brouillon sans titre" : "Le brouillon reste privé jusqu'à sa publication"}
        maxWidth="max-w-5xl"
        backButton={{
          fallbackTo: isEdit ? `/event/${eventId}` : LIST_PATH,
          label: isEdit ? "Fiche de l'événement" : "Mes événements",
        }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
          {isEdit && eventId !== null && <EventManageNav eventId={eventId} />}
          {content}
        </div>
      </div>
    </>
  );
};

export default EventFormPage;
