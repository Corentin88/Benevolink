import { Link } from "react-router";
import { ArrowRight, Building2, Flag, ShieldAlert, Tags, Users } from "lucide-react";
import { useChatReportSummary } from "../../services/hooks/use-chat-admin.service";
import { useOpenReportCount } from "../../services/hooks/use-admin-reputation.service";
import SectionHeader from "../../components/ui/SectionHeader";
import StatCard from "../../components/ui/StatCard";
import Card from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import StorageCard from "./StorageCard";
import { ClubStatusBadge } from "../../components/ClubBadges";
import LoadingState from "../../components/ui/LoadingState";
import { useGetUsers } from "../../services/hooks/use-user.service";
import { useAdminClubs } from "../../services/hooks/use-club.service";
import { useGetDomain } from "../../services/hooks/use-domain.service";
import { ROLE_LABELS, ROLE_TONES, ROLES } from "../../config/roles";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/**
 * Tableau de bord d'administration.
 * Tous les chiffres proviennent des routes admin existantes (aucune statistique simulée).
 */
const AdminDashboardPage = () => {
  const users = useGetUsers();
  const clubs = useAdminClubs();
  const domains = useGetDomain();
  // Lot 6d.4 : dossiers de modération en attente (aucun e-mail aux admins)
  const reports = useOpenReportCount();
  const chatReports = useChatReportSummary();

  const userList = users.data ?? [];
  const clubList = clubs.data ?? [];
  const countByRole = (role: (typeof ROLES)[number]) => userList.filter((u) => u.role === role).length;
  const countByStatus = (status: "active" | "archived" | "suspended") =>
    clubList.filter((club) => club.status === status).length;
  const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;

  const recentUsers = [...userList]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5);
  const recentClubs = clubList.slice(0, 5); // déjà triées par date de création (API)

  return (
    <>
      <SectionHeader
        title="Tableau de bord"
        description="Vue d'ensemble de la plateforme, à partir des données enregistrées."
      />

      <section aria-label="Chiffres clés" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-8">
        <StatCard
          label="Utilisateurs"
          icon={Users}
          value={users.data ? userList.length : undefined}
          detail={
            users.data &&
            ROLES.map((role) => `${countByRole(role)} ${ROLE_LABELS[role].toLowerCase()}${countByRole(role) > 1 ? "s" : ""}`).join(" · ")
          }
        />
        <StatCard
          label="Associations"
          icon={Building2}
          value={clubs.data ? clubList.length : undefined}
          detail={
            clubs.data &&
            [
              plural(countByStatus("active"), "active"),
              plural(countByStatus("archived"), "archivée"),
              plural(countByStatus("suspended"), "suspendue"),
            ].join(" · ")
          }
        />
        <StatCard
          label="Domaines d'activité"
          icon={Tags}
          value={domains.data ? domains.data.length : undefined}
        />
        <Link to="/admin/moderation" className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <StatCard
            label="Signalements en attente"
            icon={Flag}
            value={reports.data?.open}
            detail={reports.data && `${reports.data.reviews} contestation(s) · ${reports.data.responses} réponse(s) signalée(s)`}
          />
        </Link>
        <Link to="/admin/signalements-chat" className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <StatCard label="Signalements du chat" icon={ShieldAlert} value={chatReports.data?.open} detail="En attente d'examen par l'administration" />
        </Link>
      </section>

      <StorageCard />

      {(users.isError || clubs.isError || domains.isError) && (
        <p role="alert" className="mb-6 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          Certaines données n'ont pas pu être chargées. Rechargez la page ou réessayez plus tard.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card elevated>
          <SectionHeader
            as="h2"
            title="Derniers inscrits"
            className="mb-3!"
            actions={
              <Link to="/admin/users" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline">
                Tous les utilisateurs <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            }
          />
          {users.isLoading ? (
            <LoadingState className="py-8" />
          ) : recentUsers.length === 0 ? (
            <p className="text-sm text-ink-subtle py-4">Aucun utilisateur.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recentUsers.map((user) => (
                <li key={user.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">
                      {user.profil?.[0]
                        ? `${user.profil[0].first_name} ${user.profil[0].last_name}`
                        : "Sans profil"}
                    </p>
                    <p className="text-xs text-ink-subtle truncate">
                      {user.mail} · inscrit le {formatDate(user.created_at)}
                    </p>
                  </div>
                  <Badge tone={ROLE_TONES[user.role]}>{ROLE_LABELS[user.role]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card elevated>
          <SectionHeader
            as="h2"
            title="Dernières associations"
            className="mb-3!"
            actions={
              <Link to="/admin/associations" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline">
                Toutes les associations <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            }
          />
          {clubs.isLoading ? (
            <LoadingState className="py-8" />
          ) : recentClubs.length === 0 ? (
            <p className="text-sm text-ink-subtle py-4">Aucune association.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recentClubs.map((club) => (
                <li key={club.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{club.name}</p>
                    <p className="text-xs text-ink-subtle truncate">
                      {club.address.city} · créée le {formatDate(club.created_at)}
                    </p>
                  </div>
                  <ClubStatusBadge status={club.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
};

export default AdminDashboardPage;
