import { useNavigate } from "react-router";
import { useNotifications } from "../services/hooks/use-feedback_organizator.service";
import type { FeedbackNotification } from "../interfaces/Feedback";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/Header";

// Type pour les notifications
type TaggedFeedback = FeedbackNotification & { type: "feedback" };
type AppNotification = TaggedFeedback;

// iso en date lisible, pour avoir la date de la notification
function formaterDate(iso: string): string {
  const date = new Date(iso);
  const diffJ = Math.floor((Date.now() - date.getTime()) / 86400000); // calcul du nombre de jours écoulés, 86400000 = 1 jour en millisecondes
  if (diffJ === 0) return "Aujourd'hui";
  if (diffJ === 1) return "Hier";
  if (diffJ < 7) return `Il y a ${diffJ} jours`;
  if (diffJ < 30)
    return `Il y a ${Math.floor(diffJ / 7)} semaine${Math.floor(diffJ / 7) > 1 ? "s" : ""}`; // si moins de 30 jours, on affiche en semaines
  if (diffJ < 365) return `Il y a ${Math.floor(diffJ / 30)} mois`; // si moins de 365 jours, on affiche en mois
  if (diffJ >= 365)
    return `Il y a ${Math.floor(diffJ / 365)} an${Math.floor(diffJ / 365) > 1 ? "s" : ""}`; // si plus de 365 jours, on affiche en années
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function FeedbackNotifCard({
  notif,
  onClick,
}: {
  notif: FeedbackNotification;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white rounded-2xl border border-gray-100 px-4 py-4 sm:px-5 sm:py-5  hover:bg-linear-to-b hover:from-green-50/60 hover:to-green-200 hover:scale-[1.03] active:scale-[0.99] transition-all duration-150 shadow-gray-900/30 shadow-md"
    >
      <div className="flex  md:items-center items-start gap-3" title={notif.eventName}>
        <div className="w-15 h-15 rounded-lg bg-green-50 flex items-center justify-center shrink-0 mt-0.5">
          <img
            src={notif.eventImage ?? undefined}
            alt={notif.eventName}
            className="w-full h-full object-cover rounded-lg"
          />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 flex-col md:flex-row ">
            <p className="text-sm w-40 font-bold text-gray-900 leading-snug line-clamp-1 ">
              {notif.eventName}
            </p>
            <p className="text-xs font-medium text-gray-900 shrink-0 mt-0.5">
              {notif.organizationName}
            </p>
            <span className="text-xs text-gray-600 shrink-0 mt-0.5">
              {formaterDate(notif.eventEnd)}
            </span>
          </div>
          <p className="text-xs text-gray-600 mt-2">
            {notif.feedbackMissing} feedback
            {notif.feedbackMissing > 1 ? "s" : ""} en attente
          </p>
        </div>

        <div className="w-2 h-2 rounded-full bg-green-500 shrink-0 md:mb-6" />
      </div>
    </button>
  );
}

export default function NotificationsPage() {
  const navigate = useNavigate();

  const { data, isLoading, isError, refetch } = useNotifications();

  // transforme les données en notifications de type feedback, data ou tableau vide de item
  const notifications: AppNotification[] = (data ?? []).map((item) => ({
    type: "feedback" as const,
    ...item,
  }));

  const handleNotifClick = async (eventId: number) => {
    navigate(`/feedback/${eventId}`);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-400">Chargement…</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center max-w-sm w-full">
          <p className="text-sm text-red-500 mb-3">
            Impossible de charger les notifications.
          </p>
          <button
            onClick={() => refetch()}
            className="text-sm text-gray-400 underline"
          >
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 bg-linear-to-b from-green-600/30 via-white/10 to-green-600/40">

      <PageHeader
        title="Évaluations à faire"
        subtitle={`${notifications.length} évaluation${notifications.length > 1 ? "s" : ""} en attente`}
        maxWidth="max-w-7xl"
        backButton={{ fallbackTo: "/", label: "Retour au profil" }}
      />
      <main className="max-w-2xl mx-auto px-4 py-4 sm:px-6 lg:px-8  ">
        {notifications.length === 0 ? (
          <EmptyState
            title="Tout est à jour !"
            description="Vous avez évalué tous vos bénévoles. Revenez après vos prochains événements."
            warningMessage=""
            buttonText="Retour à l'accueil"
            buttonLink="/"
          />
        ) : (
          <div className="flex flex-col gap-3 ">
            {notifications.map((notif, index) => {
              switch (notif.type) {
                case "feedback":
                  return (
                    <FeedbackNotifCard
                      key={index}
                      notif={notif}
                      onClick={() => handleNotifClick(notif.eventId)}
                    />
                  );
                default:
                  return null;
              }
            })}
          </div>
        )}

        <div className="h-6" />
      </main>
    </div>
  );
}
