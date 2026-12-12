import { Link, NavLink, Outlet, useParams } from "react-router";
import { Award, ExternalLink, Gauge, LayoutDashboard, MessageSquareText } from "lucide-react";
import PageHeader from "../../components/Header";
import ClubManageNav from "../../components/club/ClubManageNav";
import { ClubRoleBadge, ClubStatusBadge, ClubVerifiedBadge } from "../../components/ClubBadges";
import { navPillClasses } from "../../components/navigation/navLinkClasses";
import Alert from "../../components/ui/Alert";
import LoadingState from "../../components/ui/LoadingState";
import type { ClubReputationContext } from "./reputation-context";
import { useClubId } from "../../services/hooks/use-club.service";

const TABS = [
  { to: "", label: "Vue d'ensemble", icon: LayoutDashboard, end: true },
  { to: "badges", label: "Récompenses et progression", icon: Award },
  { to: "karma", label: "Historique du karma", icon: Gauge },
  { to: "avis", label: "Avis reçus", icon: MessageSquareText },
];


/**
 * « Réputation et récompenses » dans la gestion d'une association : chaque onglet ne lit que
 * l'association de l'URL. L'API vérifie l'équipe (propriétaire, gestionnaires) sur chaque route.
 */
export default function ClubReputationLayout() {
  const { id } = useParams();
  const clubId = Number(id);
  const { data: club, isLoading, isError } = useClubId(clubId);

  if (isLoading) return <LoadingState label="Chargement de l'association…" className="min-h-[60vh]" />;
  if (isError || !club)
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>Impossible de charger cette association. Rechargez la page ou réessayez plus tard.</Alert>
      </div>
    );

  return (
    <div className="min-h-full">
      <PageHeader
        title={club.name}
        subtitle="Réputation et récompenses"
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: "/mes-associations", label: "Mes associations" }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {club.myRole && <ClubRoleBadge role={club.myRole} />}
          <ClubStatusBadge status={club.status} />
          {club.verification === "verified" && <ClubVerifiedBadge />}
          <Link
            to={`/club/${club.id}`}
            className="sm:ml-auto inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            Voir la fiche publique
          </Link>
        </div>
      </PageHeader>

      <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {!club.myRole ? (
          <Alert tone="info" title="Vous ne faites pas partie de l'équipe de cette association">
            Seuls son propriétaire et ses gestionnaires peuvent consulter sa réputation détaillée.
          </Alert>
        ) : (
          <>
            <ClubManageNav clubId={club.id} />
            <nav aria-label="Réputation et récompenses">
              <ul className="flex gap-1 overflow-x-auto pb-1">
                {TABS.map((tab) => (
                  <li key={tab.label} className="shrink-0">
                    <NavLink to={tab.to} end={tab.end} className={navPillClasses}>
                      <tab.icon className="w-4 h-4" aria-hidden="true" />
                      {tab.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            {/* key : aucun état d'onglet ne survit au passage à une autre association */}
            <Outlet key={club.id} context={{ club } satisfies ClubReputationContext} />
          </>
        )}
      </div>
    </div>
  );
}
