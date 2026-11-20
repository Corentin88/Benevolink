import { Link, Outlet, useParams } from "react-router";
import Alert from "../ui/Alert";
import LoadingState from "../ui/LoadingState";
import { buttonClasses } from "../ui/button.styles";
import { useOneEvent } from "../../services/hooks/use-event.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import type { EventCapability } from "../../interfaces/Chat";
import { capabilityAccess } from "../../utils/event-capabilities";

/**
 * Garde d'une page de gestion d'événement (lot 7j) : la page ne s'affiche, et ses requêtes de
 * gestion ne partent, que si `GET /event/:id` accorde la capacité. Confort d'affichage : l'API
 * revérifie chaque action.
 */
const EventCapabilityGuard = ({ capability }: { capability: EventCapability }) => {
  const params = useParams();
  const eventId = Number(params.id);
  const valid = Number.isInteger(eventId) && eventId > 0;
  const { data: event, isLoading, error } = useOneEvent(valid ? eventId : 0);

  if (valid && isLoading) return <LoadingState label="Vérification de vos droits…" className="py-10" />;
  const access = capabilityAccess(valid ? event : null, capability);
  if (access === "allowed") return <Outlet />;

  const forbidden = access === "denied" || getApiErrorStatus(error) === 403;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <Alert>
        {forbidden ? "Accès réservé à l'équipe de l'événement." : getApiErrorMessage(error, "Événement introuvable ou inaccessible.")}
      </Alert>
      <div>
        <Link to={valid ? `/event/${eventId}` : "/mes-evenements"} className={buttonClasses({ variant: "secondary" })}>
          {valid ? "Retour à l'événement" : "Mes événements"}
        </Link>
      </div>
    </div>
  );
};

export default EventCapabilityGuard;
