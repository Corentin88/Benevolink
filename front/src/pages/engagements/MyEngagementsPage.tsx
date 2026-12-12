import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { LucideIcon } from "lucide-react";
import {
  Ban,
  CalendarCheck,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  Heart,
  Hourglass,
  ListOrdered,
  Ticket,
} from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import type { CalendarItem, CalendarItemKind } from "../../interfaces/Discovery";
import { DiscoveryApi } from "../../services/api/Discovery.api";
import { useEngagementsCalendar } from "../../services/hooks/use-personal-space.service";
import { getApiErrorMessage, unwrapBlobError } from "../../services/utils/api-error";
import {
  KIND_ORDER,
  groupByDay,
  formatDay,
  monthGrid,
  monthOf,
  shiftAnchor,
  timeLabel,
  todayKey,
  visibleRange,
  weekDays,
  type CalendarView,
  type DayEntry,
  type DayKey,
} from "../../utils/calendar";

interface KindMeta {
  label: string;
  icon: LucideIcon;
  /** Couleur + bordure : jamais la couleur seule (icône et libellé toujours présents) */
  className: string;
}

const KINDS: Record<CalendarItemKind, KindMeta> = {
  assignment: { label: "Affectation confirmée", icon: CalendarCheck, className: "bg-brand-100 text-brand-700 border-brand-600 border-l-4" },
  application: { label: "Candidature en attente", icon: Hourglass, className: "bg-amber-50 text-amber-800 border-amber-300 border border-dashed" },
  waitlist: { label: "Liste d'attente", icon: ListOrdered, className: "bg-violet-50 text-violet-800 border-violet-300 border" },
  offer: { label: "Proposition de place", icon: Ticket, className: "bg-sky-50 text-sky-800 border-sky-400 border-2" },
  reconfirmation: { label: "Reconfirmation demandée", icon: CalendarClock, className: "bg-orange-50 text-orange-800 border-orange-500 border-l-4 border-dashed" },
  completed: { label: "Terminée", icon: CircleCheck, className: "bg-gray-100 text-gray-700 border-gray-300 border" },
  cancelled: { label: "Annulée", icon: Ban, className: "bg-red-50 text-red-700 border-red-200 border line-through decoration-red-400" },
  favorite: { label: "Favori", icon: Heart, className: "bg-rose-50 text-rose-700 border-rose-200 border" },
};

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: "month", label: "Mois" },
  { value: "week", label: "Semaine" },
  { value: "agenda", label: "Agenda" },
];

const WEEKDAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

const itemTitle = (item: CalendarItem) => (item.taskName ? `${item.taskName} — ${item.eventName}` : item.eventName);

const entryLabel = (entry: DayEntry) =>
  `${KINDS[entry.item.kind].label}, ${itemTitle(entry.item)}, ${formatDay(entry.dayKey)}, ${timeLabel(entry)}`;

/** Bloc d'un engagement : lien vers la fiche de l'événement, état en couleur, icône et texte. */
const EntryChip = ({ entry, detailed = false }: { entry: DayEntry; detailed?: boolean }) => {
  const meta = KINDS[entry.item.kind];
  const Icon = meta.icon;
  return (
    <Link
      to={`/event/${entry.item.eventId}`}
      aria-label={entryLabel(entry)}
      data-cy="calendar-entry"
      data-kind={entry.item.kind}
      className={`ds-motion flex min-w-0 items-start gap-1.5 rounded-lg px-2 py-1 text-xs hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${meta.className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block font-medium break-words">{itemTitle(entry.item)}</span>
        <span className="block opacity-90">
          {timeLabel(entry)}
          {detailed && ` · ${meta.label}`}
          {detailed && entry.item.city ? ` · ${entry.item.city}` : ""}
        </span>
      </span>
    </Link>
  );
};

const Legend = () => (
  <Card as="section" aria-label="Légende" className="!p-3">
    <ul className="flex flex-wrap gap-x-4 gap-y-2" data-cy="calendar-legend">
      {KIND_ORDER.map((kind) => {
        const meta = KINDS[kind];
        const Icon = meta.icon;
        return (
          <li key={kind} className="flex items-center gap-1.5 text-xs text-ink">
            <span className={`inline-flex h-6 w-6 items-center justify-center rounded-md ${meta.className.replace("line-through", "")}`} aria-hidden="true">
              <Icon className="w-3.5 h-3.5" />
            </span>
            {meta.label}
          </li>
        );
      })}
    </ul>
  </Card>
);

/** Liste détaillée des engagements d'un jour (jour sélectionné, semaine mobile, agenda). */
const DayList = ({ entries }: { entries: DayEntry[] }) => (
  <ul className="space-y-1.5">
    {entries.map((entry) => (
      <li key={entry.id}>
        <EntryChip entry={entry} detailed />
      </li>
    ))}
  </ul>
);

const DayHeading = ({ day, today }: { day: DayKey; today: DayKey }) => (
  <h3 className="text-sm font-semibold text-ink capitalize" aria-current={day === today ? "date" : undefined}>
    {formatDay(day)}
    {day === today && <span className="ml-2 normal-case text-xs font-medium text-brand-700">Aujourd&apos;hui</span>}
  </h3>
);

const MonthView = ({
  anchor,
  selected,
  onSelect,
  groups,
  today,
}: {
  anchor: DayKey;
  selected: DayKey;
  onSelect: (day: DayKey) => void;
  groups: Map<DayKey, DayEntry[]>;
  today: DayKey;
}) => {
  const { year, month } = monthOf(anchor);
  const grid = monthGrid(year, month);
  const selectedEntries = groups.get(selected) ?? [];
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line bg-surface-muted" aria-hidden="true">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1.5 text-center text-[11px] font-semibold uppercase text-ink-subtle">
              {d}
            </div>
          ))}
        </div>
        {grid.map((week) => (
          <div key={week[0].key} className="grid grid-cols-7 border-b border-line last:border-b-0">
            {week.map(({ key, inMonth }) => {
              const entries = groups.get(key) ?? [];
              const isSelected = key === selected;
              return (
                <div
                  key={key}
                  className={`min-h-14 sm:min-h-28 min-w-0 border-r border-line last:border-r-0 p-1 ${inMonth ? "" : "bg-gray-50/70"} ${
                    isSelected ? "ring-2 ring-inset ring-brand-500" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(key)}
                    aria-pressed={isSelected}
                    aria-label={`${formatDay(key)}, ${entries.length === 0 ? "aucun engagement" : `${entries.length} engagement${entries.length > 1 ? "s" : ""}`}`}
                    className="flex w-full flex-col items-center gap-1 rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:items-start"
                  >
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-medium ${
                        key === today ? "bg-brand-600 text-white" : inMonth ? "text-ink" : "text-ink-subtle"
                      }`}
                    >
                      {Number(key.slice(8))}
                    </span>
                    {/* Mobile : pastilles (icône + couleur) ; détail dans la liste du jour */}
                    <span className="flex flex-wrap justify-center gap-0.5 sm:hidden" aria-hidden="true">
                      {entries.slice(0, 4).map((entry) => {
                        const meta = KINDS[entry.item.kind];
                        const Icon = meta.icon;
                        return (
                          <span key={entry.id} className={`inline-flex h-4 w-4 items-center justify-center rounded ${meta.className.replace("line-through", "")}`}>
                            <Icon className="w-2.5 h-2.5" />
                          </span>
                        );
                      })}
                    </span>
                  </button>
                  <ul className="mt-1 hidden space-y-1 sm:block">
                    {entries.slice(0, 3).map((entry) => (
                      <li key={entry.id}>
                        <EntryChip entry={entry} />
                      </li>
                    ))}
                    {entries.length > 3 && (
                      <li>
                        <button
                          type="button"
                          onClick={() => onSelect(key)}
                          className="text-xs font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
                        >
                          +{entries.length - 3} autre{entries.length - 3 > 1 ? "s" : ""}
                        </button>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <Card as="section" aria-label="Jour sélectionné" aria-live="polite" className="space-y-2">
        <DayHeading day={selected} today={today} />
        {selectedEntries.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucun engagement ce jour-là.</p>
        ) : (
          <DayList entries={selectedEntries} />
        )}
      </Card>
    </div>
  );
};

const WeekView = ({ anchor, groups, today }: { anchor: DayKey; groups: Map<DayKey, DayEntry[]>; today: DayKey }) => (
  <ul className="grid gap-3 md:grid-cols-7" aria-label="Semaine">
    {weekDays(anchor).map((day) => {
      const entries = groups.get(day) ?? [];
      return (
        <li key={day} className={`min-w-0 rounded-2xl border bg-surface p-3 space-y-2 ${day === today ? "border-brand-600" : "border-line"}`}>
          <DayHeading day={day} today={today} />
          {entries.length === 0 ? <p className="text-xs text-ink-subtle">Rien de prévu.</p> : <DayList entries={entries} />}
        </li>
      );
    })}
  </ul>
);

const AgendaView = ({ groups, today }: { groups: Map<DayKey, DayEntry[]>; today: DayKey }) => {
  const days = [...groups.keys()].sort();
  if (days.length === 0) {
    return (
      <Card className="text-center text-sm text-ink-muted" role="status">
        Aucun engagement sur cette période.
      </Card>
    );
  }
  return (
    <ul className="space-y-3" aria-label="Agenda">
      {days.map((day) => (
        <li key={day}>
          <Card className="space-y-2">
            <DayHeading day={day} today={today} />
            <DayList entries={groups.get(day) ?? []} />
          </Card>
        </li>
      ))}
    </ul>
  );
};

const periodLabel = (view: CalendarView, anchor: DayKey, from: DayKey, to: DayKey) => {
  if (view === "week") return `Du ${formatDay(from, { day: "numeric", month: "long" })} au ${formatDay(to, { day: "numeric", month: "long", year: "numeric" })}`;
  return formatDay(anchor, { month: "long", year: "numeric" });
};

/** « Mes engagements » : calendrier personnel (lecture seule) en vues mois, semaine et agenda. */
const MyEngagementsPage = () => {
  const [params, setParams] = useSearchParams();
  const today = todayKey();
  const view = (VIEWS.find((v) => v.value === params.get("vue"))?.value ?? "month") as CalendarView;
  const rawDate = params.get("date");
  const anchor = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
  const [showFavorites, setShowFavorites] = useState(false);
  const [selectedDay, setSelectedDay] = useState<DayKey | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { from, to } = visibleRange(view, anchor);
  const query = useEngagementsCalendar(from, to, showFavorites);
  const groups = useMemo(() => groupByDay(query.data?.items ?? [], from, to), [query.data, from, to]);
  const selected = selectedDay && selectedDay >= from && selectedDay <= to ? selectedDay : anchor;

  const go = (changes: { vue?: CalendarView; date?: DayKey }) => {
    const next = new URLSearchParams(params);
    if (changes.vue) next.set("vue", changes.vue);
    if (changes.date) next.set("date", changes.date);
    setParams(next, { replace: true });
  };
  const navigate = (direction: -1 | 1) => {
    const date = shiftAnchor(view, anchor, direction);
    setSelectedDay(null);
    go({ date });
  };

  const exportIcs = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const blob = await DiscoveryApi.calendarIcs().catch(unwrapBlobError);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "benevolink-engagements.ics";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(getApiErrorMessage(error, "Export impossible. Réessayez."));
    } finally {
      setExporting(false);
    }
  };

  const unit = view === "week" ? "semaine" : "mois";
  const hasAny = (query.data?.items.length ?? 0) > 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-4">
      <SectionHeader
        title="Mes engagements"
        description="Vos missions, candidatures et propositions dans le temps (heure de Paris). Lecture seule : rien ne se crée ici."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<Download className="w-4 h-4" aria-hidden="true" />}
            loading={exporting}
            onClick={exportIcs}
            data-cy="export-ics"
          >
            Exporter (.ics)
          </Button>
        }
      />
      <p className="text-xs text-ink-muted -mt-3">
        L&apos;export contient vos missions confirmées (à venir et des 90 derniers jours) ; ni candidatures, ni favoris.
      </p>
      {exportError && <Alert>{exportError}</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" aria-label={`${unit === "mois" ? "Mois" : "Semaine"} précédent${unit === "mois" ? "" : "e"}`} onClick={() => navigate(-1)}>
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </Button>
        <Button variant="secondary" size="sm" aria-label={`${unit === "mois" ? "Mois" : "Semaine"} suivant${unit === "mois" ? "" : "e"}`} onClick={() => navigate(1)}>
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setSelectedDay(null);
            go({ date: today });
          }}
        >
          Aujourd&apos;hui
        </Button>
        <h2 className="flex-1 min-w-40 text-lg font-semibold text-ink capitalize" aria-live="polite">
          {periodLabel(view, anchor, from, to)}
          {query.isFetching && <span className="loading loading-spinner loading-xs ml-2 text-brand-600" aria-label="Actualisation" />}
        </h2>
        <FilterChips<CalendarView> label="Vue" value={view} options={VIEWS} onChange={(value) => go({ vue: value })} />
      </div>

      <label className="flex items-center gap-2 text-sm text-ink cursor-pointer w-fit">
        <input
          type="checkbox"
          className="checkbox checkbox-sm checkbox-success"
          checked={showFavorites}
          onChange={(e) => setShowFavorites(e.target.checked)}
        />
        Afficher mes favoris
      </label>

      <Legend />

      {query.isLoading ? (
        <LoadingState label="Chargement de votre calendrier…" />
      ) : query.isError && !query.data ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(query.error, "Impossible de charger votre calendrier.")}</Alert>
          <Button variant="secondary" onClick={() => query.refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <>
          {query.isError && <Alert>{getApiErrorMessage(query.error, "Actualisation impossible : données possiblement anciennes.")}</Alert>}
          {!hasAny && (
            <p className="text-sm text-ink-muted" role="status">
              Aucun engagement sur cette période.{" "}
              <Link to="/recherche" className="font-medium text-brand-700 hover:underline">
                Trouver une mission
              </Link>
            </p>
          )}
          {view === "month" && (
            <MonthView anchor={anchor} selected={selected} onSelect={setSelectedDay} groups={groups} today={today} />
          )}
          {view === "week" && <WeekView anchor={anchor} groups={groups} today={today} />}
          {view === "agenda" && <AgendaView groups={groups} today={today} />}
        </>
      )}
    </div>
  );
};

export default MyEngagementsPage;
