import { useEffect, useRef } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Check, Heart, Info, MapPin, Pencil, Settings2, Users } from "lucide-react";
import Alert from "../components/ui/Alert";
import { useClubImages } from "../services/hooks/use-images.service";
import PageHeader from "../components/Header";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import LoadingState from "../components/ui/LoadingState";
import SectionHeader from "../components/ui/SectionHeader";
import { buttonClasses } from "../components/ui/button.styles";
import { ClubRoleBadge, ClubStatusBadge, ClubVerifiedBadge } from "../components/ClubBadges";
import ClubReputationSection from "../components/club/ClubReputationSection";
import { getDomainStyle } from "../config/DomainStyle";
import { useClubId } from "../services/hooks/use-club.service";
import { useFavoriteToggle } from "../services/hooks/use-favorites";
import { useClubFollowers } from "../services/hooks/use-personal-space.service";
import { useAuthStore } from "../store/auth.store";
import EventCard from "../components/discovery/EventCard";
import ClubVisual from "../components/images/ClubVisual";
import { useDiscoverySearch } from "../services/hooks/use-discovery.service";
import type { EventCardData } from "../interfaces/Discovery";

/**
 * Événements à venir de l'association (6.10) : même recherche publique que la découverte
 * (publiés ou en cours, association active), 6 premiers par date, lien vers tous les résultats.
 * Aucune donnée supplémentaire sur l'association.
 */
const UpcomingEvents = ({ clubId, clubName }: { clubId: number; clubName: string }) => {
  const search = useDiscoverySearch({ mode: "events", organizations: [clubId], sort: "date", limit: 6 });
  const items = (search.data?.items ?? []) as EventCardData[];
  return (
    <Card elevated as="section" aria-label={`Événements à venir de ${clubName}`}>
      <SectionHeader as="h2" title="Événements à venir" className="mb-3!" />
      {search.isLoading ? (
        <LoadingState label="Chargement des événements…" />
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-subtle">Aucun événement à venir pour le moment.</p>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-cy="club-upcoming-events">
            {items.map((event) => (
              <li key={event.id}>
                <EventCard event={event} variant="compact" />
              </li>
            ))}
          </ul>
          {(search.data?.total ?? 0) > items.length && (
            <Link
              to={`/recherche?organizations=${clubId}`}
              className="inline-block mt-3 text-sm font-medium text-brand-700 link link-hover"
            >
              Voir les {search.data?.total} événements
            </Link>
          )}
        </>
      )}
    </Card>
  );
};

/** Suivre / Suivi + compteur public d'abonnés (suivre n'est pas adhérer). Visiteur : redirigé vers la connexion. */
const FollowBox = ({ clubId, clubName }: { clubId: number; clubName: string }) => {
  const followers = useClubFollowers(clubId);
  const { active, toggle, pending, error } = useFavoriteToggle("organization", clubId, followers.data?.following ?? false);
  const count = followers.data?.followers;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-muted p-3 sm:flex-row sm:items-center">
      <div className="flex-1 min-w-0">
        <p className="flex items-center gap-1.5 text-sm text-ink" data-cy="followers-count">
          <Users className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
          {count === undefined ? "Abonnés" : `${count} abonné${count > 1 ? "s" : ""}`}
        </p>
        <p className="text-xs text-ink-muted mt-0.5">
          Suivre n&apos;est pas adhérer : vous retrouvez ses événements et pouvez être notifié de ses publications.
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-700 mt-1">
            Action impossible pour le moment. Réessayez.
          </p>
        )}
      </div>
      <Button
        variant={active ? "secondary" : "primary"}
        size="sm"
        aria-pressed={active}
        aria-label={active ? `Ne plus suivre ${clubName}` : `Suivre ${clubName}`}
        loading={pending}
        icon={active ? <Check className="w-4 h-4" aria-hidden="true" /> : <Heart className="w-4 h-4" aria-hidden="true" />}
        onClick={toggle}
        data-cy="follow-button"
      >
        {active ? "Suivi" : "Suivre"}
      </Button>
    </div>
  );
};

/**
 * Arrivée juste après la création : confirmation, suites directes (modifier, créer un événement)
 * et rafraîchissement de la fiche dès que l'antivirus a validé le logo et la couverture envoyés.
 */
const CreatedNotice = ({ clubId, canCreateEvent }: { clubId: number; canCreateEvent: boolean }) => {
  const images = useClubImages(clubId);
  const queryClient = useQueryClient();
  const analysing = Boolean(images.data?.logo.pending || images.data?.cover.pending);
  const wasAnalysing = useRef(false);
  useEffect(() => {
    if (analysing) wasAnalysing.current = true;
    else if (wasAnalysing.current) {
      wasAnalysing.current = false;
      queryClient.invalidateQueries({ queryKey: ["club"] });
    }
  }, [analysing, queryClient]);
  return (
    <Alert tone="success">
      <span className="flex flex-col gap-2">
        <span>
          Association créée.
          {analysing && " Analyse de sécurité des images en cours : elles apparaîtront dans quelques secondes."}
        </span>
        <span className="flex flex-wrap gap-2">
          {canCreateEvent && (
            <Link to="/event/create" className={buttonClasses({ variant: "primary", size: "sm" })}>
              <CalendarPlus className="w-4 h-4" aria-hidden="true" />
              Créer un premier événement
            </Link>
          )}
          <Link to={`/club/${clubId}/edit`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Modifier la fiche
          </Link>
        </span>
      </span>
    </Alert>
  );
};

/**
 * Fiche publique d'une association. Une association non active n'est renvoyée par
 * l'API qu'à ses membres et aux admins (sinon 404 → page 404 via axios-client).
 */
const ProfileClub = () => {
  const { id } = useParams();
  const { data: club, isLoading, isError } = useClubId(Number(id));
  const isAdmin = useAuthStore((state) => state.user?.role === "admin");
  const justCreated = (useLocation().state as { created?: boolean } | null)?.created === true;

  if (isLoading) {
    return <LoadingState label="Chargement de l'association…" className="min-h-[60vh]" />;
  }
  if (isError || !club) {
    // Le 404 est déjà redirigé par axios-client ; ici, erreur réseau ou serveur
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          Impossible de charger cette association. Réessayez plus tard.
        </p>
      </div>
    );
  }

  const domains = club.domains.length > 0 ? club.domains : ["Autre"];
  const street = [club.address.num, club.address.street].filter(Boolean).join(" ");
  const fullAddress = [street, [club.address.postal_code, club.address.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  // Statut interne visible seulement de l'équipe et de l'administration
  const showStatus = (!!club.myRole || isAdmin) && club.status !== "active";

  return (
    <div className="min-h-full">
      <PageHeader title={club.name} subtitle="Présentation de l'association" maxWidth="max-w-5xl" backButton={{ label: "Retour" }}>
        {(club.demo || club.myRole || showStatus) && (
          <div className="flex flex-wrap items-center gap-2">
            {club.demo && <Badge>Démo</Badge>}
            {club.myRole && <ClubRoleBadge role={club.myRole} />}
            {showStatus && <ClubStatusBadge status={club.status} />}
            {club.myRole && (
              <Link
                to={`/club/${club.id}/gestion`}
                className={buttonClasses({ variant: "primary", size: "sm", className: "sm:ml-auto" })}
              >
                <Settings2 className="w-4 h-4" aria-hidden="true" />
                Gérer
              </Link>
            )}
          </div>
        )}
      </PageHeader>

      <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {justCreated && club.myRole && <CreatedNotice clubId={club.id} canCreateEvent={club.status === "active"} />}
        <Card flush elevated>
          <div className="bg-brand-50 flex items-center justify-center max-h-96 overflow-hidden">
            <ClubVisual club={club} variant="banner" />
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            <FollowBox clubId={club.id} clubName={club.name} />

            {club.verification === "verified" && (
              <p className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                <ClubVerifiedBadge />
                <span className="inline-flex items-center gap-1">
                  <Info className="w-3.5 h-3.5" aria-hidden="true" />
                  Vérification interne, pas une certification officielle.
                </span>
              </p>
            )}

            {fullAddress && (
              <p className="flex items-start gap-1.5 text-sm text-ink-muted">
                <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-brand-600" aria-hidden="true" />
                <span>{fullAddress}</span>
              </p>
            )}

            <ul className="flex flex-wrap gap-1.5" aria-label="Domaines d'activité">
              {domains.map((domain) => (
                <li key={domain}>
                  <Badge colorClassName={getDomainStyle(domain)}>{domain}</Badge>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card elevated as="section" aria-label={`À propos de ${club.name}`}>
          <SectionHeader as="h2" title="À propos" className="mb-3!" />
          {club.description ? (
            <p className="text-sm text-ink whitespace-pre-line leading-relaxed">{club.description}</p>
          ) : (
            <p className="text-sm text-ink-subtle">Aucune description.</p>
          )}
        </Card>

        <UpcomingEvents clubId={club.id} clubName={club.name} />

        <ClubReputationSection clubId={club.id} clubName={club.name} />
      </div>
    </div>
  );
};

export default ProfileClub;
