import { useState } from "react";
import { Link, useParams } from "react-router";
import { ListChecks, UserCheck } from "lucide-react";
import PageHeader from "../../components/Header";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import { ApplicationsPanel, WaitlistPanel, WithdrawalsPanel } from "../../components/applications/OrganizerPanels";
import Alert from "../../components/ui/Alert";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import { buttonClasses } from "../../components/ui/button.styles";
import type { EventStatus } from "../../interfaces/Event";
import { useEventApplications, useEventWithdrawals } from "../../services/hooks/use-application.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";

type Tab = "applications" | "waitlist" | "withdrawals";

/**
 * Gestion des candidatures d'un événement par l'équipe de l'association (/event/:id/candidatures) :
 * décisions, listes d'attente et propositions de place, examen des désistements (lot 4b).
 * Toutes les règles (droits, capacité, chevauchements…) sont contrôlées par l'API.
 */
const EventApplicationsPage = () => {
  const params = useParams();
  const eventId = Number(params.id);
  const valid = Number.isInteger(eventId) && eventId > 0;
  const apps = useEventApplications(valid ? eventId : 0, valid);
  const withdrawals = useEventWithdrawals(valid ? eventId : 0, valid);
  const [tab, setTab] = useState<Tab>("applications");

  if (apps.isLoading) return <LoadingState label="Chargement des candidatures…" className="py-10" />;
  if (!valid || apps.isError || !apps.data)
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>
          {getApiErrorStatus(apps.error) === 403
            ? "Vous ne gérez pas l'association de cet événement."
            : getApiErrorMessage(apps.error, "Événement introuvable ou inaccessible.")}
        </Alert>
      </div>
    );

  const data = apps.data;
  const readOnly = data.event.status === "end" || data.event.status === "cancelled";
  const pending = data.applications.filter((a) => a.state === "in_progress").length;
  const waiting = data.applications.filter((a) => a.state === "waitlisted").length;
  const toReview = (withdrawals.data ?? []).filter((w) => w.status === "pending_review").length;

  return (
    <>
      <PageHeader
        title="Candidatures"
        subtitle={data.event.name || "Événement sans titre"}
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: `/event/${data.event.id}`, label: "Fiche de l'événement" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-5xl mx-auto flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <EventStatusBadge status={data.event.status as EventStatus} />
              <span>Heure locale : {data.event.timezone}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to={`/event/${data.event.id}/taches`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                Tâches et créneaux
              </Link>
              {data.event.status !== "published" && (
                <Link to={`/event/${data.event.id}/presences`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Participations
                </Link>
              )}
            </div>
          </div>
          {readOnly && (
            <Alert tone="info">Événement terminé ou annulé : candidatures et listes d'attente sont consultables, plus modifiables. Les désistements tardifs restent à examiner.</Alert>
          )}

          <FilterChips
            label="Afficher"
            value={tab}
            onChange={setTab}
            options={[
              { value: "applications", label: "Candidatures", count: pending },
              { value: "waitlist", label: "Listes d'attente", count: waiting },
              { value: "withdrawals", label: "Désistements", count: toReview },
            ]}
          />

          {tab === "applications" && <ApplicationsPanel data={data} readOnly={readOnly} />}
          {tab === "waitlist" && <WaitlistPanel data={data} readOnly={readOnly} />}
          {tab === "withdrawals" &&
            (withdrawals.isLoading ? (
              <LoadingState label="Chargement des désistements…" className="py-6" />
            ) : withdrawals.isError || !withdrawals.data ? (
              <Alert>{getApiErrorMessage(withdrawals.error, "Impossible de charger les désistements.")}</Alert>
            ) : (
              <WithdrawalsPanel withdrawals={withdrawals.data} tz={data.event.timezone} readOnly={false} />
            ))}
        </div>
      </div>
    </>
  );
};

export default EventApplicationsPage;
