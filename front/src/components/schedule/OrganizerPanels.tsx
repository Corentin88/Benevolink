import { useState } from "react";
import { ArrowRight, History, UserCheck } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Card from "../ui/Card";
import LoadingState from "../ui/LoadingState";
import FilterChips from "../ui/FilterChips";
import {
  EVENT_STATUS_LABEL,
  RECONFIRMATION_STATUS_META,
  SCHEDULE_CHANGE_KIND_LABEL,
} from "../../config/reconfirmationDisplay";
import type { ReconfirmationStatus } from "../../interfaces/Schedule";
import { useEventHistory, useEventReconfirmations } from "../../services/hooks/use-schedule.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatEventDate, formatEventTime, formatSlot } from "../../utils/event-time";

const stamp = (iso: string, tz: string) => `${formatEventDate(iso, tz)} à ${formatEventTime(iso, tz)}`;

type Filter = "all" | "pending" | "answered";

/**
 * Réponses des bénévoles aux changements d'horaires (équipe de l'association) : en attente
 * d'abord, puis acceptées, refusées, expirées, annulées. Données réelles de l'API.
 */
export function ReconfirmationPanel({ eventId, timezone }: { eventId: number; timezone: string }) {
  const { data, isLoading, isError, error } = useEventReconfirmations(eventId);
  const [filter, setFilter] = useState<Filter>("pending");

  const items = (data?.items ?? []).filter((i) => i.status !== "superseded");
  const visible = items.filter((i) =>
    filter === "all" ? true : filter === "pending" ? i.status === "pending" : i.status !== "pending",
  );

  return (
    <Card as="section" aria-labelledby="reconf-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reconf-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
          <UserCheck className="w-5 h-5 text-brand-700" aria-hidden="true" />
          Reconfirmations
        </h2>
        {data && (
          <div className="flex flex-wrap gap-1.5">
            {(["pending", "accepted", "refused", "expired"] as ReconfirmationStatus[]).map((s) => (
              <Badge key={s} tone={RECONFIRMATION_STATUS_META[s].tone}>
                {RECONFIRMATION_STATUS_META[s].label} · {data.summary[s]}
              </Badge>
            ))}
          </div>
        )}
      </div>
      {isLoading ? (
        <LoadingState label="Chargement des réponses…" />
      ) : isError ? (
        <Alert>{getApiErrorMessage(error, "Réponses indisponibles.")}</Alert>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-muted">
          Aucune reconfirmation : aucun horaire occupé n'a été modifié. En cas de changement d'horaire d'un créneau
          occupé, chaque bénévole concerné devra accepter ou refuser le nouvel horaire.
        </p>
      ) : (
        <>
          <FilterChips
            label="Filtrer les réponses"
            options={[
              { value: "pending", label: `En attente (${data!.summary.pending})` },
              { value: "answered", label: "Traitées" },
              { value: "all", label: "Toutes" },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
          />
          {visible.length === 0 ? (
            <p className="text-sm text-ink-muted">Aucune demande dans cette catégorie.</p>
          ) : (
            <ul className="divide-y divide-line">
              {visible.map((r) => (
                <li key={r.id} className="py-2.5 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{r.volunteer.name}</span>
                    <span className="text-sm text-ink-muted">{r.task.name}</span>
                    {r.kind === "application" && <Badge>Candidature</Badge>}
                    <Badge tone={RECONFIRMATION_STATUS_META[r.status].tone} dot>
                      {RECONFIRMATION_STATUS_META[r.status].label}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
                    <span className="line-through decoration-ink-subtle">
                      {formatSlot(r.previousStart, r.previousEnd, timezone)}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" aria-label="devient" />
                    <span className="text-ink">{formatSlot(r.proposedStart, r.proposedEnd, timezone)}</span>
                  </div>
                  <p className="text-xs text-ink-subtle">
                    {r.status === "pending"
                      ? `Réponse attendue avant le ${stamp(r.respondBefore, timezone)}`
                      : r.respondedAt
                        ? `Répondu le ${stamp(r.respondedAt, timezone)}`
                        : `Demandé le ${stamp(r.createdAt, timezone)}`}
                    {r.note ? ` · « ${r.note} »` : ""}
                  </p>
                  {r.status === "refused" && (
                    <p className="text-xs text-amber-800">
                      Place libérée : proposez un autre créneau à ce bénévole ou ouvrez la place à d'autres candidats.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

/** Historique consultable par l'équipe : statuts de l'événement et changements d'horaires. */
export function ScheduleHistoryPanel({ eventId, timezone }: { eventId: number; timezone: string }) {
  const { data, isLoading, isError, error } = useEventHistory(eventId);

  return (
    <Card as="section" aria-labelledby="history-title" className="flex flex-col gap-3">
      <h2 id="history-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
        <History className="w-5 h-5 text-brand-700" aria-hidden="true" />
        Historique des modifications
      </h2>
      {isLoading ? (
        <LoadingState label="Chargement de l'historique…" />
      ) : isError ? (
        <Alert>{getApiErrorMessage(error, "Historique indisponible.")}</Alert>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {[
            ...(data?.scheduleChanges ?? []).map((c) => ({
              key: `c${c.id}`,
              at: c.at,
              title:
                c.scope === "event"
                  ? "Dates de l'événement"
                  : `${SCHEDULE_CHANGE_KIND_LABEL[c.kind]}${c.taskName ? ` · ${c.taskName}` : ""}`,
              detail:
                c.kind === "dates" && c.oldStart && c.oldEnd && c.newStart && c.newEnd ? (
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span>{formatSlot(c.oldStart, c.oldEnd, timezone)}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-label="devient" />
                    <span className="text-ink">{formatSlot(c.newStart, c.newEnd, timezone)}</span>
                  </span>
                ) : c.oldStart && c.oldEnd ? (
                  formatSlot(c.oldStart, c.oldEnd, timezone)
                ) : null,
              reason: c.reason,
              by: c.by,
              badge: c.requiresReconfirmation ? (
                <Badge tone="warning">
                  Reconfirmation · {c.reconfirmations.accepted ?? 0} acceptée(s), {c.reconfirmations.refused ?? 0}{" "}
                  refusée(s), {c.reconfirmations.pending ?? 0} en attente
                </Badge>
              ) : null,
            })),
            ...(data?.statusHistory ?? []).map((s) => ({
              key: `s${s.id}`,
              at: s.at,
              title: `Statut : ${EVENT_STATUS_LABEL[s.to] ?? s.to}`,
              detail: null,
              reason: s.reason,
              by: s.by ?? "Automatique",
              badge: null,
            })),
          ]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((entry) => (
              <li key={entry.key} className="border-l-2 border-brand-200 pl-3 flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink">{entry.title}</span>
                  {entry.badge}
                </div>
                {entry.detail && <div className="text-sm text-ink-muted">{entry.detail}</div>}
                <p className="text-xs text-ink-subtle">
                  {stamp(entry.at, timezone)}
                  {entry.by ? ` · ${entry.by}` : ""}
                  {entry.reason ? ` · ${entry.reason}` : ""}
                </p>
              </li>
            ))}
        </ol>
      )}
    </Card>
  );
}
