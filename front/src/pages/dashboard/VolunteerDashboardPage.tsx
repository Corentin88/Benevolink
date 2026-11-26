import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  Award,
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  HandHeart,
  Heart,
  History,
  MessageCircle,
  Pencil,
  RefreshCw,
  Star,
} from "lucide-react";
import KarmaGauge from "../../components/engagement/KarmaGauge";
import Avatar from "../../components/ui/Avatar";
import Card from "../../components/ui/Card";
import { buttonClasses } from "../../components/ui/button.styles";
import { useHome } from "../../services/hooks/use-discovery.service";
import { useMyBadges, useMyKarma, useMyReviews } from "../../services/hooks/use-engagement.service";
import { useUnreadNotifications } from "../../services/hooks/use-notification.service";
import { useProfil } from "../../services/hooks/use-profil.service";
import { formatMissionWhen } from "../../utils/discovery-format";
import { formatScore } from "../../utils/engagement";
import { volunteerToDo } from "../../utils/volunteer-dashboard";

const linkClasses =
  "inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

const TODO_ICONS: Record<string, ReactNode> = {
  offers: <HandHeart className="h-5 w-5" aria-hidden="true" />,
  reconfirmations: <RefreshCw className="h-5 w-5" aria-hidden="true" />,
  reviews: <Star className="h-5 w-5" aria-hidden="true" />,
  notifications: <Bell className="h-5 w-5" aria-hidden="true" />,
  applications: <ClipboardList className="h-5 w-5" aria-hidden="true" />,
};

/** Pages de l'espace bénévole : un seul niveau, intitulés explicites. */
const ACTIVITIES = [
  { to: "/mes-candidatures", label: "Mes candidatures", hint: "Suivi, listes d'attente, propositions de place", icon: ClipboardList },
  { to: "/mes-engagements", label: "Mon calendrier", hint: "Missions à venir, export agenda", icon: CalendarRange },
  { to: "/mes-reconfirmations", label: "Changements d'horaires", hint: "Reports à accepter ou refuser", icon: CalendarClock },
  { to: "/profile-benevole/ProfileHistory", label: "Missions réalisées", hint: "Historique de vos participations", icon: History },
  { to: "/mes-conversations", label: "Conversations", hint: "Échanges avec les équipes des événements", icon: MessageCircle },
  { to: "/mes-favoris", label: "Favoris", hint: "Événements, missions et associations suivis", icon: Heart },
];

/**
 * Tableau de bord du bénévole (recette UX) : ce qui demande une action, la prochaine mission,
 * la synthèse karma / badges / évaluations et l'accès direct aux pages de l'espace bénévole.
 * Données réelles seulement (accueil, notifications, engagement) ; aucune nouvelle route d'API.
 */
export default function VolunteerDashboardPage() {
  const home = useHome({});
  const unread = useUnreadNotifications();
  const karma = useMyKarma();
  const badges = useMyBadges();
  const reviews = useMyReviews();
  // Même cache que la barre de navigation : aucune requête supplémentaire
  const profile = useProfil().data;

  const todo = volunteerToDo(home.data?.shortcuts ?? null, unread.data ?? 0);
  const next = home.data?.nextMission ?? null;
  const reviewSummary = reviews.data?.pages[0]?.summary ?? null;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header>
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">Mon tableau de bord</h1>
        <p className="mt-1 text-sm text-ink-muted">Vos actions en attente, votre prochaine mission et votre engagement.</p>
      </header>

      {profile && (
        <section
          aria-label="Mon profil"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
          data-cy="dash-identity"
        >
          <Avatar src={profile.profil_picture} first={profile.first_name} last={profile.last_name} size="lg" />
          <p className="min-w-0 flex-1 break-words font-semibold text-ink">
            {profile.first_name} {profile.last_name}
          </p>
          <Link
            to="/profile-benevole/ProfileMain?modifier=1"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
            data-cy="dash-edit-profile"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Modifier mon profil
          </Link>
        </section>
      )}

      <section aria-labelledby="dash-todo" className="flex flex-col gap-3">
        <h2 id="dash-todo" className="text-lg font-semibold text-ink">
          À traiter
        </h2>
        {home.isPending ? (
          <p role="status" className="text-sm text-ink-muted">
            Chargement…
          </p>
        ) : todo.length === 0 ? (
          <p className="text-sm text-ink-muted" data-cy="dash-todo-empty">
            Rien à traiter pour le moment.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-cy="dash-todo">
            {todo.map((item) => (
              <li key={item.key}>
                <Link
                  to={item.to}
                  className="ds-motion flex h-full items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                    {TODO_ICONS[item.key]}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-2xl font-bold tabular-nums text-ink">{item.count}</span>
                    <span className="block text-sm text-ink-muted">{item.label}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {next && (
        <Card as="section" aria-labelledby="dash-next" className="flex flex-wrap items-center justify-between gap-3 border-brand-200 bg-brand-50/50">
          <div className="flex min-w-0 items-center gap-3">
            <CalendarCheck className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="dash-next" className="text-xs font-medium uppercase tracking-wide text-brand-700">
                Votre prochaine mission
              </h2>
              <p className="text-sm font-semibold text-ink">
                {next.taskName} · {next.eventName}
              </p>
              <p className="text-xs text-ink-muted">{formatMissionWhen(next.start, next.end, next.timezone)}</p>
            </div>
          </div>
          <Link to={`/event/${next.eventId}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
            Voir l'événement
          </Link>
        </Card>
      )}

      <section aria-labelledby="dash-engagement" className="flex flex-col gap-3" data-cy="dash-engagement">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="dash-engagement" className="text-lg font-semibold text-ink">
            Mon engagement
          </h2>
          <Link to="/mon-engagement" className={linkClasses}>
            Tout voir <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Card elevated>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-ink">Karma</h3>
              <Link to="/mon-engagement/karma" className={linkClasses}>
                Historique <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            {karma.data ? (
              <KarmaGauge balance={karma.data.balance} scale={karma.data.scale} />
            ) : (
              <p className="text-sm text-ink-muted">{karma.isPending ? "Chargement…" : "Karma indisponible."}</p>
            )}
            <p className="mt-2 text-xs text-ink-subtle">Fiabilité : progresse avec les participations validées, baisse en cas d'absence non justifiée.</p>
          </Card>
          <Card elevated>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-ink">Badges</h3>
              <Link to="/mon-engagement/badges" className={linkClasses}>
                Collection <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <p className="flex items-center gap-2 text-3xl font-bold tabular-nums text-ink">
              <Award className="h-6 w-6 text-brand-700" aria-hidden="true" />
              {badges.data ? badges.data.earned.length : "—"}
            </p>
            <p className="mt-2 text-xs text-ink-subtle">Jalons obtenus avec vos missions validées ; ils ne se perdent pas.</p>
          </Card>
          <Card elevated>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-ink">Évaluations reçues</h3>
              <Link to="/mon-engagement/evaluations" className={linkClasses}>
                Détail <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <p className="text-2xl font-bold text-ink">{reviewSummary ? formatScore(reviewSummary.overall) : "—"}</p>
            <p className="mt-2 text-xs text-ink-subtle">
              {reviewSummary && reviewSummary.count > 0
                ? `Moyenne de ${reviewSummary.count} évaluation${reviewSummary.count > 1 ? "s" : ""} publiée${reviewSummary.count > 1 ? "s" : ""}.`
                : "Avis des associations, publiés après votre propre évaluation ou à l'échéance."}
            </p>
          </Card>
        </div>
      </section>

      <section aria-labelledby="dash-activities" className="flex flex-col gap-3">
        <h2 id="dash-activities" className="text-lg font-semibold text-ink">
          Mes activités
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACTIVITIES.map((a) => (
            <li key={a.to}>
              <Link
                to={a.to}
                className="ds-motion flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-4 hover:border-brand-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <a.icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                <span>
                  <span className="block font-medium text-ink">{a.label}</span>
                  <span className="block text-sm text-ink-muted">{a.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
