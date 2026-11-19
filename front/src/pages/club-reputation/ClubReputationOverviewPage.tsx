import { Link } from "react-router";
import { CalendarCheck, MessageSquareText, Users } from "lucide-react";
import BadgeTrackCard from "../../components/engagement/BadgeTrackCard";
import ReviewScores, { ORGANIZATION_CRITERIA } from "../../components/engagement/ReviewScores";
import { NOT_REVIEWED, OrganizationKarmaCard } from "../../components/club/ClubReputationSection";
import Alert from "../../components/ui/Alert";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import StatCard from "../../components/ui/StatCard";
import { useClubBadges, useClubReputation } from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatScore, nextBadges } from "../../utils/engagement";
import { useReputationClub } from "./reputation-context";

const linkClasses = "text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline";

/** Vue d'ensemble : karma, chiffres validés, avis et prochains badges de l'association. */
export default function ClubReputationOverviewPage() {
  const club = useReputationClub();
  const reputation = useClubReputation(club.id);
  const badges = useClubBadges(club.id);

  if (reputation.isPending || badges.isPending) return <LoadingState label="Chargement de la réputation…" />;
  const error = reputation.error ?? badges.error;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger la réputation de l'association.")}</Alert>;

  const rep = reputation.data!;
  const upcoming = nextBadges(badges.data!.progress ?? []);

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-1">
          <OrganizationKarmaCard reputation={rep} />
          <Link to="karma" className={`${linkClasses} inline-block mt-2`}>
            Voir l'historique du karma
          </Link>
        </div>
        <StatCard label="Événements réalisés" value={rep.stats.realizedEvents} icon={CalendarCheck} />
        <StatCard label="Bénévoles mobilisés" value={rep.stats.distinctVolunteers} icon={Users} />
      </div>

      <Card elevated as="section" aria-label="Avis des bénévoles" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold text-ink">
            <MessageSquareText className="w-4 h-4 text-brand-600" aria-hidden="true" />
            Avis des bénévoles
          </h2>
          <Link to="avis" className={linkClasses}>
            Gérer les avis reçus
          </Link>
        </div>
        <p className="text-sm text-ink-muted">
          Note globale : <span className="font-semibold text-ink">{formatScore(rep.reviews.overall, NOT_REVIEWED)}</span>
          {" · "}
          {rep.reviews.count.toLocaleString("fr-FR")} avis publié{rep.reviews.count > 1 ? "s" : ""}
        </p>
        <ReviewScores criteria={ORGANIZATION_CRITERIA} values={rep.reviews.criteria} emptyLabel={NOT_REVIEWED} />
      </Card>

      <section aria-label="Prochains badges">
        <SectionHeader
          as="h2"
          title="Prochains badges"
          description={`${rep.badges.length.toLocaleString("fr-FR")} badge${rep.badges.length > 1 ? "s" : ""} obtenu${rep.badges.length > 1 ? "s" : ""}.`}
          actions={
            <Link to="badges" className={linkClasses}>
              Toutes les récompenses
            </Link>
          }
          className="mb-4"
        />
        {upcoming.length === 0 ? (
          <p className="text-sm text-ink-subtle">Tous les paliers disponibles sont atteints.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((t) => (
              <BadgeTrackCard key={`${t.family}|${t.criterion}|${t.refKey}`} track={t} compact />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
