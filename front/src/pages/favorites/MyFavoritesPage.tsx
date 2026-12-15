import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Building2, CalendarSearch, Heart, ShieldCheck, Users } from "lucide-react";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { buttonClasses } from "../../components/ui/button.styles";
import EventCard from "../../components/discovery/EventCard";
import MissionCard from "../../components/discovery/MissionCard";
import type { EventCardData, FavoriteTab, FollowedOrganization, MissionCardData } from "../../interfaces/Discovery";
import {
  useFavoriteIds,
  useToggleEventFavorite, useToggleSlotFavorite,
  useToggleFollow,
} from "../../services/hooks/use-favorites";
import { useFavoritesList } from "../../services/hooks/use-personal-space.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

type Scope = "current" | "history";

const TABS: { value: FavoriteTab; param: string; label: string }[] = [
  { value: "events", param: "evenements", label: "Événements" },
  { value: "missions", param: "missions", label: "Missions" },
  { value: "organizations", param: "associations", label: "Associations suivies" },
];

const STATUS_LABELS: Record<string, string> = { end: "Terminé", cancelled: "Annulé", published: "À venir", in_progress: "En cours" };

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Favori dont l'événement n'est plus visible : carte neutre, sans lien, retrait possible. */
const UnavailableEventCard = ({ event, slot = false }: { event: EventCardData; slot?: boolean }) => {
  const removeEvent = useToggleEventFavorite();
  const removeSlot = useToggleSlotFavorite();
  const remove = slot ? removeSlot : removeEvent;
  return (
    <Card as="article" data-cy="favorite-unavailable" className="flex flex-col gap-3 bg-surface-muted">
      <div>
        <p className="font-semibold text-ink">Événement indisponible</p>
        <p className="text-sm text-ink-muted mt-1">
          Cet événement n&apos;est plus visible{STATUS_LABELS[event.status] ? ` (${STATUS_LABELS[event.status].toLowerCase()})` : ""}.
          Vous pouvez le retirer de vos favoris.
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        icon={<Heart className="w-4 h-4" aria-hidden="true" />}
        loading={remove.isPending}
        onClick={() => remove.mutate({ id: event.id, on: false })}
      >
        Retirer des favoris
      </Button>
    </Card>
  );
};

const OrganizationFavoriteCard = ({ organization }: { organization: FollowedOrganization }) => {
  const unfollow = useToggleFollow();
  return (
    <Card as="article" elevated data-cy="followed-organization" className="flex flex-col gap-3">
      <div className="min-w-0">
        <h3 className="font-semibold text-ink break-words">
          <Link
            to={`/club/${organization.id}`}
            className="hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
          >
            {organization.name}
          </Link>
        </h3>
        <p className="text-sm text-ink-muted mt-0.5">{organization.city ?? "Ville non renseignée"}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {organization.demo && <Badge>Démo</Badge>}
        {organization.verified && (
          <Badge tone="brand">
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            Vérifiée
          </Badge>
        )}
        <Badge tone="info">
          <CalendarSearch className="w-3 h-3" aria-hidden="true" />
          {plural(organization.upcomingEvents, "événement à venir", "événements à venir")}
        </Badge>
        <Badge tone="neutral">
          <Users className="w-3 h-3" aria-hidden="true" />
          {plural(organization.followers, "abonné", "abonnés")}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2 mt-auto">
        <Link to={`/recherche?organizations=${organization.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
          Voir ses événements
        </Link>
        <Button
          variant="ghost"
          size="sm"
          loading={unfollow.isPending}
          aria-label={`Ne plus suivre ${organization.name}`}
          onClick={() => unfollow.mutate({ id: organization.id, on: false })}
        >
          Ne plus suivre
        </Button>
      </div>
    </Card>
  );
};

const Pagination = ({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) =>
  pages > 1 ? (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-3 pt-2">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Précédent
      </Button>
      <span className="text-sm text-ink-muted" aria-live="polite">
        Page {page} sur {pages}
      </span>
      <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Suivant
      </Button>
    </nav>
  ) : null;

const emptyCopy: Record<FavoriteTab, { current: [string, string]; history: [string, string] }> = {
  events: {
    current: ["Aucun événement favori à venir", "Touchez le cœur d'un événement pour le retrouver ici."],
    history: ["Aucun événement favori passé", "Vos favoris terminés ou annulés apparaîtront ici."],
  },
  missions: {
    current: ["Aucune mission favorite à venir", "Touchez le cœur d'une mission pour la retrouver ici."],
    history: ["Aucune mission favorite passée", "Vos missions favorites terminées ou annulées apparaîtront ici."],
  },
  organizations: {
    current: ["Vous ne suivez aucune association", "Suivre une association permet de retrouver ses événements, sans adhérer."],
    history: ["", ""],
  },
};

/** « Mes favoris » : événements, missions et associations suivies (privé, sans limite). */
const MyFavoritesPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.param === params.get("onglet")) ?? TABS[0];
  const scope: Scope = tab.value !== "organizations" && params.get("periode") === "historique" ? "history" : "current";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const list = useFavoritesList<EventCardData | MissionCardData | FollowedOrganization>(tab.value, scope, page);
  const ids = useFavoriteIds();

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  // Retrait immédiat : un élément dont le cœur vient d'être retiré disparaît sans attendre le rechargement
  const stillFavorite = (item: EventCardData | MissionCardData | FollowedOrganization): boolean => {
    if (!ids.data) return true;
    if (tab.value === "events") return ids.data.events.includes((item as EventCardData).id);
    if (tab.value === "missions") return ids.data.slots.includes((item as MissionCardData).slotId);
    return ids.data.organizations.includes((item as FollowedOrganization).id);
  };
  const items = (list.data?.items ?? []).filter(stillFavorite);

  let body: ReactNode;
  if (list.isLoading) body = <LoadingState label="Chargement de vos favoris…" />;
  else if (list.isError || !list.data) {
    body = (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          {getApiErrorMessage(list.error, "Impossible de charger vos favoris.")}
        </p>
        <Button variant="secondary" onClick={() => list.refetch()}>
          Réessayer
        </Button>
      </div>
    );
  } else if (items.length === 0) {
    const [title, description] = emptyCopy[tab.value][scope];
    body = (
      <EmptyState
        title={title}
        description={description}
        icon={<Heart className="w-8 h-8" />}
        action={{ label: "Rechercher des événements", to: "/recherche", icon: <CalendarSearch className="w-5 h-5" aria-hidden="true" /> }}
      />
    );
  } else {
    body = (
      <>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={tab.label}>
          {items.map((item) => {
            if (tab.value === "organizations") {
              const org = item as FollowedOrganization;
              return (
                <li key={`o${org.id}`} className="flex">
                  <div className="w-full">
                    <OrganizationFavoriteCard organization={org} />
                  </div>
                </li>
              );
            }
            if (tab.value === "missions") {
              const mission = item as MissionCardData;
              return (
                <li key={`s${mission.slotId}`}>
                  {mission.unavailable ? (
                    <UnavailableEventCard slot event={{ id: mission.slotId, name: "", unavailable: true } as EventCardData} />
                  ) : (
                    <MissionCard mission={mission} />
                  )}
                </li>
              );
            }
            const event = item as EventCardData;
            return (
              <li key={`e${event.id}`}>
                {event.unavailable ? <UnavailableEventCard event={event} /> : <EventCard event={event} />}
              </li>
            );
          })}
        </ul>
        <Pagination page={list.data.page} pages={list.data.pages} onChange={(p) => update({ page: p > 1 ? String(p) : null })} />
      </>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <SectionHeader
        title="Mes favoris"
        description="Événements, missions et associations que vous suivez. Ces listes sont privées."
        actions={
          <Link to="/recherche" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <CalendarSearch className="w-4 h-4" aria-hidden="true" />
            Rechercher
          </Link>
        }
      />

      <div role="tablist" aria-label="Type de favoris" className="flex gap-1 overflow-x-auto border-b border-line pb-2">
        {TABS.map((t) => {
          const selected = t.value === tab.value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              id={`fav-tab-${t.param}`}
              aria-selected={selected}
              aria-controls="fav-panel"
              onClick={() => update({ onglet: t.param, periode: null, page: null })}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                selected ? "bg-brand-100 text-brand-700" : "text-ink-muted hover:bg-gray-100 hover:text-ink"
              }`}
            >
              {t.value === "organizations" ? (
                <Building2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Heart className="w-4 h-4" aria-hidden="true" />
              )}
              {t.label}
            </button>
          );
        })}
      </div>

      <div id="fav-panel" role="tabpanel" aria-labelledby={`fav-tab-${tab.param}`} className="space-y-4">
        {tab.value !== "organizations" && (
          <FilterChips<Scope>
            label="Période"
            value={scope}
            onChange={(value) => update({ periode: value === "history" ? "historique" : null, page: null })}
            options={[
              { value: "current", label: "À venir" },
              { value: "history", label: "Historique" },
            ]}
          />
        )}
        {scope === "history" && (
          <p className="text-xs text-ink-muted">Événements et missions terminés ou annulés, séparés de vos favoris à venir.</p>
        )}
        {body}
      </div>
    </div>
  );
};

export default MyFavoritesPage;
