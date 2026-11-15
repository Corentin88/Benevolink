import { useState } from "react";
import { Link } from "react-router";
import { Building2, CalendarDays, ExternalLink, Mail, MapPin } from "lucide-react";
import SectionHeader from "../../components/ui/SectionHeader";
import SearchField from "../../components/ui/SearchField";
import FilterChips from "../../components/ui/FilterChips";
import Card from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import LoadingState from "../../components/ui/LoadingState";
import UiEmptyState from "../../components/ui/EmptyState";
import { useAdminClubs } from "../../services/hooks/use-club.service";

type StatusFilter = "all" | "active" | "disabled";

/**
 * Supervision des associations (lecture seule).
 * La vérification, la suspension et l'archivage arrivent avec le lot « Associations ».
 */
const AdminClubsPage = () => {
  const { data: clubs = [], isLoading, isError } = useAdminClubs();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");

  const query = search.trim().toLowerCase();
  const filtered = clubs.filter((club) => {
    const matchStatus =
      status === "all" || (status === "active" ? club.is_public : !club.is_public);
    const matchSearch =
      !query ||
      club.name.toLowerCase().includes(query) ||
      club.address.city.toLowerCase().includes(query) ||
      club.user.mail.toLowerCase().includes(query);
    return matchStatus && matchSearch;
  });

  const activeCount = clubs.filter((club) => club.is_public).length;

  return (
    <>
      <SectionHeader
        title="Associations"
        description={`${clubs.length} association${clubs.length > 1 ? "s" : ""} enregistrée${clubs.length > 1 ? "s" : ""}`}
      />

      <div className="flex flex-col gap-3 mb-5 md:flex-row md:items-center md:justify-between">
        <SearchField
          label="Rechercher une association"
          placeholder="Nom, ville ou e-mail du responsable…"
          value={search}
          onChange={setSearch}
          className="md:max-w-sm w-full"
        />
        <FilterChips
          label="Filtrer par statut"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "Toutes", count: clubs.length },
            { value: "active", label: "Actives", count: activeCount },
            { value: "disabled", label: "Désactivées", count: clubs.length - activeCount },
          ]}
        />
      </div>

      {isLoading ? (
        <LoadingState label="Chargement des associations…" />
      ) : isError ? (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          Impossible de charger les associations.
        </p>
      ) : filtered.length === 0 ? (
        <UiEmptyState
          icon={<Building2 className="w-8 h-8" />}
          title="Aucune association trouvée"
          description={clubs.length === 0 ? "Aucune association n'a encore été créée." : "Modifiez la recherche ou le filtre."}
        />
      ) : (
        <ul className="grid gap-3">
          {filtered.map((club) => (
            <Card as="li" key={club.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ink">{club.name}</p>
                  <Badge tone={club.is_public ? "brand" : "neutral"} dot>
                    {club.is_public ? "Active" : "Désactivée"}
                  </Badge>
                </div>
                <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <div className="flex items-center gap-1">
                    <dt className="sr-only">Ville</dt>
                    <MapPin className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                    <dd>{club.address.city} ({club.address.postal_code})</dd>
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <dt className="sr-only">Responsable</dt>
                    <Mail className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                    <dd className="truncate">{club.user.mail}</dd>
                  </div>
                  <div className="flex items-center gap-1">
                    <dt className="sr-only">Événements</dt>
                    <CalendarDays className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
                    <dd>
                      {club._count.event} événement{club._count.event > 1 ? "s" : ""}
                    </dd>
                  </div>
                </dl>
              </div>
              {club.is_public && (
                <Link
                  to={`/club/${club.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline shrink-0"
                >
                  Voir la fiche publique
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  <span className="sr-only">(nouvel onglet)</span>
                </Link>
              )}
            </Card>
          ))}
        </ul>
      )}
    </>
  );
};

export default AdminClubsPage;
