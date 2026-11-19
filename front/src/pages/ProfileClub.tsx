import { Link, useParams } from "react-router";
import { Building2, Info, MapPin, Settings2 } from "lucide-react";
import PageHeader from "../components/Header";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import LoadingState from "../components/ui/LoadingState";
import SectionHeader from "../components/ui/SectionHeader";
import { buttonClasses } from "../components/ui/button.styles";
import { ClubRoleBadge, ClubStatusBadge, ClubVerifiedBadge } from "../components/ClubBadges";
import ClubReputationSection from "../components/club/ClubReputationSection";
import { getDomainStyle } from "../config/DomainStyle";
import { useClubId } from "../services/hooks/use-club.service";
import { useAuthStore } from "../store/auth.store";

/**
 * Fiche publique d'une association. Une association non active n'est renvoyée par
 * l'API qu'à ses membres et aux admins (sinon 404 → page 404 via axios-client).
 */
const ProfileClub = () => {
  const { id } = useParams();
  const { data: club, isLoading, isError } = useClubId(Number(id));
  const isAdmin = useAuthStore((state) => state.user?.role === "admin");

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

  const cover = club.medias?.[0];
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
        {(club.myRole || showStatus) && (
          <div className="flex flex-wrap items-center gap-2">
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
        <Card flush elevated>
          <div className="bg-brand-50 flex items-center justify-center max-h-96 overflow-hidden">
            {cover ? (
              <img
                src={cover.url}
                alt={cover.title ? `${cover.title} — ${club.name}` : `Visuel de l'association ${club.name}`}
                className="w-full max-h-96 object-cover"
              />
            ) : (
              <div className="h-48 w-full flex items-center justify-center text-brand-600" aria-hidden="true">
                <Building2 className="w-14 h-14" />
              </div>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-4">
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

        <ClubReputationSection clubId={club.id} clubName={club.name} />
      </div>
    </div>
  );
};

export default ProfileClub;
