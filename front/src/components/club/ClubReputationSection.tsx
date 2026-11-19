import { Award, CalendarCheck, Gauge, MessageSquareText, Star, Users } from "lucide-react";
import type { OrganizationReputation } from "../../interfaces/Engagement";
import { useClubReputation, useClubReviews } from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatScore, karmaDemonstrated } from "../../utils/engagement";
import BadgeMedal, { TierBadge } from "../engagement/BadgeMedal";
import KarmaGauge from "../engagement/KarmaGauge";
import ReviewScores, { ORGANIZATION_CRITERIA } from "../engagement/ReviewScores";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import LoadingState from "../ui/LoadingState";
import SectionHeader from "../ui/SectionHeader";
import StatCard from "../ui/StatCard";
import OrganizationReviewCard from "./OrganizationReviewCard";

export const NOT_REVIEWED = "Pas encore évaluée";

/**
 * Karma associatif. Sans événement réalisé, le capital de départ n'est pas présenté comme une
 * fiabilité démontrée : aucune jauge, une explication.
 */
export function OrganizationKarmaCard({ reputation }: { reputation: Pick<OrganizationReputation, "karma" | "stats"> }) {
  const { karma, stats } = reputation;
  return (
    <Card elevated>
      <h3 className="flex items-center gap-2 font-semibold text-ink mb-3">
        <Gauge className="w-4 h-4 text-brand-600" aria-hidden="true" />
        Karma associatif
      </h3>
      {karmaDemonstrated(stats) ? (
        <>
          <KarmaGauge balance={karma.balance} scale={karma.scale} />
          <p className="text-xs text-ink-subtle mt-2">
            Score sur {karma.scale.max}, gagné uniquement par des événements réellement réalisés.
          </p>
        </>
      ) : (
        <p className="text-sm text-ink-muted">
          Pas encore d'événement réalisé : le karma de départ ({karma.scale.initial}/{karma.scale.max}) ne reflète
          pas encore une fiabilité démontrée.
        </p>
      )}
    </Card>
  );
}

/** Réputation de la fiche publique : chiffres, badges obtenus, avis publiés (API publique). */
export default function ClubReputationSection({ clubId, clubName }: { clubId: number; clubName: string }) {
  const reputation = useClubReputation(clubId);

  return (
    <section aria-label="Réputation" className="space-y-4">
      <SectionHeader
        as="h2"
        title="Réputation"
        className="mb-0!"
        description="Calculée à partir des événements réalisés et des avis des bénévoles. Le statut « vérifiée » en est indépendant."
      />
      {reputation.isPending ? (
        <LoadingState label="Chargement de la réputation…" />
      ) : reputation.isError ? (
        <Alert>{getApiErrorMessage(reputation.error, "Impossible de charger la réputation de l'association.")}</Alert>
      ) : (
        <ReputationContent reputation={reputation.data} clubId={clubId} clubName={clubName} />
      )}
    </section>
  );
}

function ReputationContent({
  reputation,
  clubId,
  clubName,
}: {
  reputation: OrganizationReputation;
  clubId: number;
  clubName: string;
}) {
  const { stats, badges, reviews } = reputation;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-1">
          <OrganizationKarmaCard reputation={reputation} />
        </div>
        <StatCard label="Événements réalisés" value={stats.realizedEvents} icon={CalendarCheck} />
        <StatCard label="Bénévoles mobilisés" value={stats.distinctVolunteers} icon={Users} />
        <Card elevated>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-ink-muted">Note des bénévoles</p>
              <p className="mt-1 text-xl font-bold text-ink tabular-nums">{formatScore(reviews.overall, NOT_REVIEWED)}</p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
              <Star className="w-5 h-5" />
            </span>
          </div>
          <p className="mt-3 text-xs text-ink-subtle">
            {reviews.count === 0 ? "Aucun avis publié" : `${reviews.count.toLocaleString("fr-FR")} avis publié${reviews.count > 1 ? "s" : ""}`}
          </p>
        </Card>
      </div>

      <Card elevated as="section" aria-labelledby="club-badges-title">
        <h3 id="club-badges-title" className="flex items-center gap-2 font-semibold text-ink mb-3">
          <Award className="w-4 h-4 text-brand-600" aria-hidden="true" />
          Badges obtenus
        </h3>
        {badges.length === 0 ? (
          <p className="text-sm text-ink-subtle">Aucun badge obtenu pour l'instant.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {badges.map((b) => (
              <li key={b.code} className="flex items-start gap-3">
                <BadgeMedal badge={b} size="sm" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink break-words">
                    {b.name}
                    {b.tier && <TierBadge tier={b.tier} />}
                  </p>
                  {b.refKey && <p className="text-xs text-ink-subtle break-words">{b.refLabel ?? b.refKey}</p>}
                  <p className="text-xs text-ink-muted">
                    {b.description}
                    {b.archived && " Badge retiré du catalogue, acquis conservé."}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card elevated as="section" aria-labelledby="club-reviews-title" className="space-y-4">
        <h3 id="club-reviews-title" className="flex items-center gap-2 font-semibold text-ink">
          <MessageSquareText className="w-4 h-4 text-brand-600" aria-hidden="true" />
          Avis des bénévoles
        </h3>
        <ReviewScores criteria={ORGANIZATION_CRITERIA} values={reviews.criteria} emptyLabel={NOT_REVIEWED} />
        {reviews.count === 0 ? (
          <p className="text-sm text-ink-subtle">
            {clubName} n'a pas encore reçu d'avis publié. Les avis sont déposés par les bénévoles après un événement réalisé.
          </p>
        ) : (
          <PublicReviewList clubId={clubId} />
        )}
      </Card>
    </>
  );
}

/** Avis publiés, paginés (curseur de l'API), sans auteur ni événement. */
function PublicReviewList({ clubId }: { clubId: number }) {
  const list = useClubReviews(clubId);
  if (list.isPending) return <LoadingState label="Chargement des avis…" />;
  if (list.isError && !list.data)
    return <Alert>{getApiErrorMessage(list.error, "Impossible de charger les avis.")}</Alert>;
  const items = list.data!.pages.flatMap((p) => p.items);
  return (
    <>
      <ul className="space-y-3">
        {items.map((r) => (
          <OrganizationReviewCard key={r.id} review={r} />
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            Afficher plus d'avis
          </Button>
        </div>
      )}
      {list.isFetchNextPageError && <Alert>{getApiErrorMessage(list.error, "Chargement impossible.")}</Alert>}
    </>
  );
}
