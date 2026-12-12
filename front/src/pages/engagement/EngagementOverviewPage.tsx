import { Link } from "react-router";
import { Award, Building2, CalendarCheck, ChevronRight, ClipboardPen, Sprout } from "lucide-react";
import BadgeMedal, { TierBadge } from "../../components/engagement/BadgeMedal";
import BadgeTrackCard from "../../components/engagement/BadgeTrackCard";
import KarmaGauge from "../../components/engagement/KarmaGauge";
import ReviewScores, { VOLUNTEER_CRITERIA } from "../../components/engagement/ReviewScores";
import Alert from "../../components/ui/Alert";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import StatCard from "../../components/ui/StatCard";
import { buttonClasses } from "../../components/ui/button.styles";
import { useMyBadges, useMyKarma, useMyReviews } from "../../services/hooks/use-engagement.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { criterionValue, formatScore, nextBadges, reviewsToDo } from "../../utils/engagement";

const signedPoints = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)} pts`;

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

const linkClasses =
  "inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

/** Vue d'ensemble : karma, chiffres clés, badges récents et à venir, évaluations. */
export default function EngagementOverviewPage() {
  const karma = useMyKarma();
  const badges = useMyBadges();
  const reviews = useMyReviews();

  if (karma.isPending || badges.isPending || reviews.isPending) return <LoadingState label="Chargement de votre engagement…" />;
  const error = karma.error ?? badges.error ?? reviews.error;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger votre engagement.")}</Alert>;

  const { earned, progress } = badges.data!;
  const events = criterionValue(progress, "events");
  const organizations = criterionValue(progress, "distinct_organizations");
  const proven = (events ?? 0) > 0;
  const items = reviews.data!.pages.flatMap((p) => p.items);
  const summary = reviews.data!.pages[0].summary;
  const todo = reviewsToDo(items);
  // Compteur global de l'API (indépendant de la pagination des participations)
  const toDoCount = reviews.data!.pages[0].toDoCount;
  const upcoming = nextBadges(progress, 3);
  const { balance, scale } = karma.data!;

  return (
    <div className="space-y-8">
      {!proven && (
        <Card elevated className="flex flex-col sm:flex-row sm:items-center gap-4">
          <span className="w-12 h-12 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
            <Sprout className="w-6 h-6" />
          </span>
          <div className="flex-1">
            <h2 className="font-semibold text-ink">Votre parcours commence ici</h2>
            <p className="text-sm text-ink-muted">
              Dès qu'une association validera votre première participation, vos badges, votre historique et vos
              évaluations apparaîtront dans cet espace.
            </p>
          </div>
          <Link to="/" className={buttonClasses({ variant: "primary", size: "md" })}>
            Trouver une mission
          </Link>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card elevated className="lg:col-span-1">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-ink">Karma</h2>
            <Link to="karma" className={linkClasses}>
              Historique <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
          <KarmaGauge balance={balance} scale={scale} />
          <p className="text-xs text-ink-subtle mt-2">
            {proven
              ? "Score de fiabilité issu de vos participations validées et engagements tenus."
              : `Capital de départ de ${scale.initial} points : votre fiabilité se construira avec vos premières missions.`}
          </p>
        </Card>
        <div className="grid gap-4 sm:grid-cols-3 lg:col-span-2">
          <StatCard label="Événements validés" value={events ?? 0} icon={CalendarCheck} />
          <StatCard label="Associations différentes" value={organizations ?? 0} icon={Building2} />
          <StatCard label="Badges obtenus" value={earned.length} icon={Award} />
        </div>
      </div>

      <section aria-labelledby="engagement-how" data-cy="engagement-how">
        <h2 id="engagement-how" className="text-lg font-semibold text-ink mb-3">
          Comment ça marche
        </h2>
        <dl className="grid gap-3 md:grid-cols-3">
          <Card>
            <dt className="font-medium text-ink">Karma : votre fiabilité</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              Départ à {scale.initial} points, entre {scale.min} et {scale.max}. Participation validée {signedPoints(scale.rules.participation)},
              remplacement de dernière minute {signedPoints(scale.rules.lateReplacement)}, désistement tardif retenu{" "}
              {signedPoints(scale.rules.lateWithdrawal)}, absence non justifiée {signedPoints(scale.rules.noShow)}. Les équipes
              d'organisation voient le nombre seul, jamais le détail.
            </dd>
          </Card>
          <Card>
            <dt className="font-medium text-ink">Badges : vos jalons</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              Obtenus avec vos missions validées (nombre d'événements, catégories, domaines, associations). Une baisse de
              karma ne retire aucun badge.
            </dd>
          </Card>
          <Card>
            <dt className="font-medium text-ink">Évaluations : l'avis des associations</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              Après chaque événement, vous et l'association vous évaluez mutuellement. Les avis sont révélés quand les deux
              sont déposés, ou à l'échéance. Aucun classement public.
            </dd>
          </Card>
        </dl>
      </section>

      <section aria-label="Derniers badges">
        <SectionHeader
          as="h2"
          title="Derniers badges"
          actions={
            <Link to="badges" className={linkClasses}>
              Toute la collection <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          }
        />
        {earned.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucun badge pour l'instant : le premier arrive avec votre première participation validée.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {earned.slice(0, 4).map((b) => (
              <Card as="li" key={b.code} className="flex items-center gap-3">
                <BadgeMedal badge={b} size="sm" />
                <div className="min-w-0">
                  <p className="font-medium text-ink break-words">{b.name}</p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    {b.tier && <TierBadge tier={b.tier} />}
                    <span className="text-xs text-ink-subtle">le {dateFr(b.awardedAt)}</span>
                  </div>
                </div>
              </Card>
            ))}
          </ul>
        )}
      </section>

      {upcoming.length > 0 && (
        <section aria-label="Prochains badges à débloquer">
          <SectionHeader as="h2" title="Prochains badges à débloquer" />
          <ul className="grid gap-3 md:grid-cols-3">
            {upcoming.map((t) => (
              <BadgeTrackCard key={`${t.family}|${t.criterion}|${t.refKey}`} track={t} compact />
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Évaluations" className="grid gap-4 lg:grid-cols-2">
        <Card elevated>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-ink">Évaluations reçues</h2>
            <Link to="evaluations" className={linkClasses}>
              Détail <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
          <p className="text-2xl font-bold text-ink">{formatScore(summary.overall)}</p>
          <p className="text-xs text-ink-subtle mb-3">
            {summary.count === 0
              ? "Aucune évaluation publiée pour l'instant."
              : `Moyenne de ${summary.count} évaluation${summary.count > 1 ? "s" : ""} publiée${summary.count > 1 ? "s" : ""}.`}
          </p>
          {summary.count > 0 && <ReviewScores criteria={VOLUNTEER_CRITERIA} values={summary.criteria} />}
        </Card>
        <Card elevated>
          <div className="flex items-center gap-2 mb-3">
            <ClipboardPen className="w-5 h-5 text-brand-700" aria-hidden="true" />
            <h2 className="font-semibold text-ink">Évaluations à faire</h2>
          </div>
          {toDoCount === 0 ? (
            <p className="text-sm text-ink-muted">Aucune association à évaluer pour le moment.</p>
          ) : (
            <ul className="space-y-2">
              {todo.slice(0, 3).map((i) => (
                <li key={i.windowId} className="flex items-center justify-between gap-3 rounded-xl bg-surface-muted px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink break-words">{i.organization.name}</p>
                    <p className="text-xs text-ink-subtle break-words">
                      {i.event.name} · avant le {dateFr(i.deadlineAt)}
                    </p>
                  </div>
                  <Link to="evaluations" className={buttonClasses({ variant: "secondary", size: "sm" })}>
                    Évaluer
                  </Link>
                </li>
              ))}
              {toDoCount > Math.min(todo.length, 3) && (
                <li className="text-xs text-ink-subtle">
                  et {toDoCount - Math.min(todo.length, 3)} autre{toDoCount - Math.min(todo.length, 3) > 1 ? "s" : ""}…
                </li>
              )}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}
