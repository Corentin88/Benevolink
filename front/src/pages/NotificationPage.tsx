import { useNavigate } from "react-router";
import { useNotifications } from "../services/hooks/use-feedback_organizator.service";
import type { FeedbackNotification } from "../interfaces/Feedback";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/Header";
import Badge, { type BadgeTone } from "../components/ui/Badge";
import { REVIEW_TODO_LABELS, type ReviewTodoState } from "../utils/engagement";

// iso en date lisible, pour avoir la date de la notification
function formaterDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const diffJ = Math.floor((Date.now() - date.getTime()) / 86400000); // calcul du nombre de jours écoulés, 86400000 = 1 jour en millisecondes
  if (diffJ === 0) return "Aujourd'hui";
  if (diffJ === 1) return "Hier";
  if (diffJ < 7) return `Il y a ${diffJ} jours`;
  if (diffJ < 30)
    return `Il y a ${Math.floor(diffJ / 7)} semaine${Math.floor(diffJ / 7) > 1 ? "s" : ""}`; // si moins de 30 jours, on affiche en semaines
  if (diffJ < 365) return `Il y a ${Math.floor(diffJ / 30)} mois`; // si moins de 365 jours, on affiche en mois
  return `Il y a ${Math.floor(diffJ / 365)} an${Math.floor(diffJ / 365) > 1 ? "s" : ""}`; // plus de 365 jours : en années
}

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const STATE_TONES: Record<ReviewTodoState, BadgeTone> = { to_do: "warning", done: "brand", expired: "neutral" };
const SECTIONS: { state: ReviewTodoState; title: string }[] = [
  { state: "to_do", title: "À faire" },
  { state: "expired", title: "Délai dépassé" },
  { state: "done", title: "Terminées" },
];

function FeedbackNotifCard({ notif, onClick }: { notif: FeedbackNotification; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white rounded-2xl border border-gray-100 px-4 py-4 sm:px-5 sm:py-5  hover:bg-linear-to-b hover:from-green-50/60 hover:to-green-200 hover:scale-[1.03] active:scale-[0.99] transition-all duration-150 shadow-gray-900/30 shadow-md"
    >
      <div className="flex  md:items-center items-start gap-3" title={notif.eventName}>
        <div className="w-15 h-15 rounded-lg bg-green-50 flex items-center justify-center shrink-0 mt-0.5">
          {notif.eventImage && (
            <img src={notif.eventImage} alt="" className="w-full h-full object-cover rounded-lg" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 flex-col md:flex-row ">
            <p className="text-sm font-bold text-gray-900 leading-snug line-clamp-1 min-w-0">{notif.eventName}</p>
            <p className="text-xs font-medium text-gray-900 shrink-0 mt-0.5">{notif.organizationName}</p>
            <span className="text-xs text-gray-600 shrink-0 mt-0.5">{formaterDate(notif.eventEnd)}</span>
          </div>
          <p className="text-xs text-gray-600 mt-2">
            {notif.feedbackDone} / {notif.totalAssigned} bénévole{notif.totalAssigned > 1 ? "s" : ""} évalué
            {notif.feedbackDone > 1 ? "s" : ""}
            {notif.feedbackMissing > 0 && ` · ${notif.feedbackMissing} à faire avant le ${dateFr(notif.deadlineAt)}`}
            {notif.feedbackExpired > 0 && ` · ${notif.feedbackExpired} non déposée${notif.feedbackExpired > 1 ? "s" : ""} dans le délai`}
          </p>
          {notif.feedbackDone > 0 && (
            <p className="text-xs text-gray-500 mt-1">
              {notif.awaitingReveal > 0
                ? `${notif.awaitingReveal} en attente de révélation`
                : "Évaluations déposées révélées"}
            </p>
          )}
        </div>

        <Badge tone={STATE_TONES[notif.state]} dot>
          {REVIEW_TODO_LABELS[notif.state]}
        </Badge>
      </div>
    </button>
  );
}

/**
 * « Évaluations à faire » de l'organisateur : événements de ses associations avec des bénévoles
 * éligibles, à faire, terminés ou dont le délai est dépassé (60 derniers jours). Compteurs de
 * l'API seuls : jamais l'avis du bénévole sur l'association.
 */
export default function NotificationsPage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useNotifications();
  const items = data ?? [];
  const toDo = items.filter((n) => n.state === "to_do");

  if (isLoading) {
    return (
      <div className="min-h-[calc(100dvh-4rem)] bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-500">Chargement…</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-[calc(100dvh-4rem)] bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center max-w-sm w-full">
          <p className="text-sm text-red-500 mb-3">Impossible de charger les évaluations.</p>
          <button onClick={() => refetch()} className="text-sm text-gray-600 underline">
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-gray-50 bg-linear-to-b from-green-600/30 via-white/10 to-green-600/40">
      <PageHeader
        title="Évaluations à faire"
        subtitle={`${toDo.length} événement${toDo.length > 1 ? "s" : ""} en attente d'évaluation`}
        maxWidth="max-w-7xl"
        backButton={{ fallbackTo: "/", label: "Retour au profil" }}
      />
      <main className="max-w-2xl mx-auto px-4 py-4 sm:px-6 lg:px-8  ">
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 mb-4 text-xs text-sky-800">
          Chaque bénévole dont la participation a été validée peut être évalué pendant 30 jours après l’événement.
          Votre évaluation et la sienne restent confidentielles jusqu’à ce que les deux soient déposées, ou
          jusqu’à la fin du délai.
        </div>

        {toDo.length === 0 && (
          <EmptyState
            title="Tout est à jour !"
            description="Vous avez évalué tous vos bénévoles. Revenez après vos prochains événements."
            warningMessage=""
            buttonText="Retour à l'accueil"
            buttonLink="/"
          />
        )}

        {SECTIONS.map(({ state, title }) => {
          const list = items.filter((n) => n.state === state);
          if (list.length === 0) return null;
          return (
            <section key={state} aria-label={title} className="mt-4 first:mt-0">
              <h2 className="text-sm font-semibold text-gray-700 mb-2">{title}</h2>
              <div className="flex flex-col gap-3">
                {list.map((notif) => (
                  <FeedbackNotifCard
                    key={notif.eventId}
                    notif={notif}
                    onClick={() => navigate(`/feedback/${notif.eventId}`)}
                  />
                ))}
              </div>
            </section>
          );
        })}

        <div className="h-6" />
      </main>
    </div>
  );
}
