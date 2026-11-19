import type { BadgeTrack } from "../../interfaces/Engagement";
import { progressRatio, remainingText } from "../../utils/engagement";
import Card from "../ui/Card";
import BadgeMedal, { TierBadge } from "./BadgeMedal";

interface BadgeTrackCardProps {
  track: BadgeTrack;
  /** Version compacte (vue d'ensemble) */
  compact?: boolean;
}

/**
 * Une piste de badges : meilleur palier obtenu, puis progression vers le suivant.
 * Valeurs (seuils, compteur, reste à faire) fournies telles quelles par l'API.
 */
const BadgeTrackCard = ({ track, compact = false }: BadgeTrackCardProps) => {
  const shown = track.best ?? track.next!;
  const ratio = progressRatio(track);
  const ref = track.refKey ? (track.refLabel ?? track.refKey) : null;
  return (
    <Card as="li" className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <BadgeMedal badge={shown} locked={!track.best} size={compact ? "sm" : "md"} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-semibold text-ink break-words">{shown.name}</h3>
            {track.best?.tier && <TierBadge tier={track.best.tier} />}
          </div>
          {ref && <p className="text-xs text-ink-subtle break-words">{ref}</p>}
          {!compact && <p className="text-sm text-ink-muted mt-1">{shown.description}</p>}
          <p className="sr-only">{track.best ? "Badge obtenu." : "Badge pas encore obtenu."}</p>
        </div>
      </div>

      {track.next ? (
        <div>
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted mb-1">
            <span className="min-w-0 break-words">
              {track.best ? "Prochain palier : " : "Objectif : "}
              <span className="font-medium text-ink">{track.next.name}</span>
            </span>
            <span className="tabular-nums shrink-0">
              {Math.min(track.current, track.next.threshold)}/{track.next.threshold}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={`Progression vers ${track.next.name}`}
            aria-valuemin={0}
            aria-valuemax={track.next.threshold}
            aria-valuenow={Math.min(track.current, track.next.threshold)}
            className="h-2 rounded-full bg-gray-100 overflow-hidden"
          >
            <div className="h-full rounded-full bg-brand-500 ds-motion transition-all" style={{ width: `${ratio * 100}%` }} />
          </div>
          {track.next.remaining > 0 && (
            <p className="text-xs text-ink-subtle mt-1">{remainingText(track.criterion, track.next.remaining)}</p>
          )}
        </div>
      ) : (
        <p className="text-xs font-medium text-brand-700">Palier le plus élevé atteint</p>
      )}
    </Card>
  );
};

export default BadgeTrackCard;
