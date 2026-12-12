import { ArrowRight, TriangleAlert } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import type { ScheduleImpact } from "../../interfaces/Schedule";
import { formatSlot } from "../../utils/event-time";

/**
 * Conséquences d'un report ou d'une annulation, affichées avant confirmation (aperçu de l'API)
 * puis après enregistrement : créneaux déplacés, bénévoles concernés, chevauchements.
 */
const ImpactSummary = ({
  impact,
  timezone,
  mode,
}: {
  impact: ScheduleImpact;
  timezone: string;
  mode: "reschedule" | "cancel";
}) => {
  const people = impact.affected.length;
  return (
    <div className="flex flex-col gap-3">
      {people === 0 ? (
        <Alert tone="info">
          {mode === "cancel"
            ? "Aucun bénévole n'est inscrit ni candidat sur ce créneau."
            : "Modification mineure : aucun bénévole engagé n'est concerné, elle sera appliquée et historisée."}
        </Alert>
      ) : mode === "cancel" ? (
        <Alert tone="warning">
          {people} engagement{people > 1 ? "s seront annulés" : " sera annulé"} et les bénévoles concernés seront
          informés. Les inscriptions restent dans l'historique.
        </Alert>
      ) : (
        <Alert tone="warning">
          Modification importante : {people} bénévole{people > 1 ? "s devront" : " devra"} reconfirmer le nouvel horaire.
          Leur place est conservée en attendant ; sans réponse avant le début du créneau, leur participation sera
          annulée.
        </Alert>
      )}

      {impact.slots.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-ink mb-1">
            Créneau{impact.slots.length > 1 ? "x déplacés" : " déplacé"} ({impact.slots.length})
          </h3>
          <ul className="flex flex-col gap-1 text-sm text-ink-muted max-h-48 overflow-y-auto">
            {impact.slots.map((s) => (
              <li key={s.slotId} className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium text-ink">{s.taskName}</span>
                <span>{formatSlot(s.oldStart, s.oldEnd, timezone)}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-label="devient" />
                <span className="text-ink">{formatSlot(s.newStart, s.newEnd, timezone)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {people > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-ink mb-1">Bénévoles concernés ({people})</h3>
          <ul className="divide-y divide-line text-sm max-h-56 overflow-y-auto">
            {impact.affected.map((a) => (
              <li key={`${a.kind}-${a.id}`} className="py-1.5 flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{a.name}</span>
                <span className="text-ink-muted">{a.taskName}</span>
                <Badge tone={a.kind === "assignment" ? "brand" : "neutral"}>
                  {a.kind === "assignment" ? "Affecté" : "Candidature en attente"}
                </Badge>
                {a.conflict && (
                  <Badge tone="warning">
                    <TriangleAlert className="w-3 h-3" aria-hidden="true" />
                    Chevauche une autre de ses missions
                  </Badge>
                )}
              </li>
            ))}
          </ul>
          {impact.conflicts > 0 && (
            <p className="text-xs text-ink-subtle mt-1">
              Un bénévole en chevauchement ne pourra accepter le nouvel horaire qu'après avoir libéré son autre mission.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default ImpactSummary;
