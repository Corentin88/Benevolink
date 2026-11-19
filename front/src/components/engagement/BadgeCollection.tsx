import { useState } from "react";
import { Archive, Award } from "lucide-react";
import type { BadgeDefinition, BadgeTrack, EarnedBadge } from "../../interfaces/Engagement";
import { archivedBadges, matchesFilter, type BadgeFilter } from "../../utils/engagement";
import Card from "../ui/Card";
import UiEmptyState from "../ui/EmptyState";
import FilterChips from "../ui/FilterChips";
import SectionHeader from "../ui/SectionHeader";
import BadgeMedal, { TierBadge } from "./BadgeMedal";
import BadgeTrackCard from "./BadgeTrackCard";

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

interface BadgeCollectionProps<G extends string> {
  title: string;
  description: string;
  earned: EarnedBadge[];
  progress: BadgeTrack[];
  groups: { key: G; title: string; description: string }[];
  groupOf: (b: Pick<BadgeDefinition, "family" | "criterion">) => G;
  empty: { description: string; action?: { label: string; to: string } };
  /** Texte des badges conservés (retirés du catalogue) */
  archivedDescription: string;
}

/**
 * Collection de badges (bénévole ou association) : pistes par famille, meilleur palier, progression
 * vers le suivant (seuils et compteurs de l'API), filtres et badges conservés hors catalogue.
 */
export default function BadgeCollection<G extends string>({
  title,
  description,
  earned,
  progress,
  groups,
  groupOf,
  empty,
  archivedDescription,
}: BadgeCollectionProps<G>) {
  const [filter, setFilter] = useState<BadgeFilter>("all");
  const archived = archivedBadges(earned);
  const visible = progress.filter((t) => matchesFilter(t, filter));
  const count = (f: BadgeFilter) => progress.filter((t) => matchesFilter(t, f)).length;

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h2"
        title={title}
        description={description}
        actions={
          <FilterChips
            label="Filtrer les badges"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Tous", count: count("all") },
              { value: "earned", label: "Obtenus", count: count("earned") },
              { value: "progress", label: "En progression", count: count("progress") },
            ]}
          />
        }
      />

      {visible.length === 0 ? (
        <UiEmptyState
          icon={<Award className="w-8 h-8" />}
          title={filter === "earned" ? "Aucun badge obtenu pour l'instant" : "Aucun badge en cours"}
          description={empty.description}
          action={empty.action}
        />
      ) : (
        groups.map((group) => {
          const tracks = visible.filter((t) => groupOf(t) === group.key);
          if (tracks.length === 0) return null;
          return (
            <section key={group.key} aria-label={group.title}>
              <SectionHeader as="h2" title={group.title} description={group.description} className="mb-4" />
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tracks.map((t) => (
                  <BadgeTrackCard key={`${t.family}|${t.criterion}|${t.refKey}`} track={t} />
                ))}
              </ul>
            </section>
          );
        })
      )}

      {archived.length > 0 && filter !== "progress" && (
        <section aria-label="Badges retirés du catalogue">
          <SectionHeader as="h2" title="Badges conservés" description={archivedDescription} className="mb-4" />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {archived.map((b) => (
              <Card as="li" key={b.code} className="flex items-start gap-3">
                <BadgeMedal badge={b} size="sm" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="font-semibold text-ink break-words">{b.name}</h3>
                    {b.tier && <TierBadge tier={b.tier} />}
                  </div>
                  {b.refKey && <p className="text-xs text-ink-subtle break-words">{b.refLabel ?? b.refKey}</p>}
                  <p className="text-sm text-ink-muted mt-1">{b.description}</p>
                  <p className="flex items-center gap-1 text-xs text-ink-subtle mt-1">
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    Obtenu le {dateFr(b.firstAwardedAt)} · retiré du catalogue
                  </p>
                </div>
              </Card>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
