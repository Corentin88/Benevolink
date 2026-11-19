import { useId } from "react";
import { MessageSquareReply } from "lucide-react";
import type { VolunteerProfileInEvent } from "../../interfaces/Engagement";
import {
  useVolunteerProfileInEvent,
  useVolunteerReviewsInEvent,
} from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { BADGE_GROUPS, badgeGroup, experienceLabel, formatMonth, formatScore } from "../../utils/engagement";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import LoadingState from "../ui/LoadingState";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import BadgeMedal, { TierBadge } from "./BadgeMedal";
import KarmaGauge from "./KarmaGauge";
import ReviewScores, { VOLUNTEER_CRITERIA } from "./ReviewScores";

interface VolunteerProfileModalProps {
  eventId: number;
  volunteerId: number;
  /** Nom déjà connu (titre affiché pendant le chargement) */
  name: string;
  onClose: () => void;
}

/**
 * Profil d'un bénévole pour l'équipe d'un événement où il est candidat ou affecté : l'API vérifie
 * ce contexte. Données chargées à l'ouverture ; aucune coordonnée, aucun historique de karma,
 * aucune progression privée. Une information, jamais un critère automatique de décision.
 */
export default function VolunteerProfileModal({ eventId, volunteerId, name, onClose }: VolunteerProfileModalProps) {
  const titleId = useId();
  const profile = useVolunteerProfileInEvent(eventId, volunteerId);
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush>
      <div className="flex flex-col max-h-[90vh]">
        <ModalHeader titleId={titleId} title={profile.data?.volunteer.name ?? name} subtitle="Profil du bénévole" onClose={onClose} />
        <ModalBody className="space-y-5">
          {profile.isPending ? (
            <LoadingState label="Chargement du profil…" />
          ) : profile.isError ? (
            <Alert>{getApiErrorMessage(profile.error, "Impossible de charger le profil de ce bénévole.")}</Alert>
          ) : (
            <ProfileContent profile={profile.data} eventId={eventId} />
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} fullWidth>
            Fermer
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

function ProfileContent({ profile, eventId }: { profile: VolunteerProfileInEvent; eventId: number }) {
  const { volunteer, karma, stats, badges, reviews } = profile;
  return (
    <>
      <section aria-label="Présentation" className="flex items-start gap-3">
        {volunteer.picture ? (
          <img src={volunteer.picture} alt="" className="w-14 h-14 rounded-full object-cover shrink-0" />
        ) : (
          <span
            className="w-14 h-14 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center font-semibold shrink-0"
            aria-hidden="true"
          >
            {volunteer.name.charAt(0)}
          </span>
        )}
        <div className="min-w-0 space-y-2">
          {volunteer.description ? (
            <p className="text-sm text-ink-muted whitespace-pre-line break-words">{volunteer.description}</p>
          ) : (
            <p className="text-sm text-ink-subtle">Aucune présentation.</p>
          )}
          {volunteer.skills.length > 0 && (
            <ul className="flex flex-wrap gap-1" aria-label="Compétences">
              {volunteer.skills.map((s) => (
                <li key={s}>
                  <Badge tone="neutral">{s}</Badge>
                </li>
              ))}
            </ul>
          )}
          {volunteer.domains.length > 0 && (
            <p className="text-xs text-ink-subtle">Domaines d'intérêt : {volunteer.domains.join(", ")}</p>
          )}
        </div>
      </section>

      <section aria-label="Engagement" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-line p-3">
          <h3 className="text-sm font-semibold text-ink mb-2">Karma</h3>
          {stats.realizedEvents > 0 ? (
            <KarmaGauge balance={karma.balance} scale={karma.scale} />
          ) : (
            <p className="text-sm text-ink-muted">
              Aucune participation validée pour l'instant : le karma de départ ({karma.scale.initial}) ne dit rien de sa
              fiabilité. Un nouveau bénévole est un candidat légitime.
            </p>
          )}
        </div>
        <dl className="rounded-xl border border-line p-3 grid grid-cols-2 gap-2 text-sm">
          <div className="col-span-2">
            <dt className="text-xs text-ink-subtle">Participations</dt>
            <dd className="font-semibold text-ink">{experienceLabel(stats.realizedEvents)}</dd>
          </div>
          <Stat label="Remplacements" value={stats.lateReplacements} />
          <Stat label="Associations" value={stats.distinctOrganizations} />
          <Stat label="Catégories de missions" value={stats.distinctCategories} />
          <Stat label="Domaines" value={stats.distinctDomains} />
        </dl>
      </section>

      <section aria-label="Badges obtenus">
        <h3 className="text-sm font-semibold text-ink mb-2">Badges obtenus</h3>
        {badges.length === 0 ? (
          <p className="text-sm text-ink-subtle">Aucun badge pour l'instant.</p>
        ) : (
          <div className="space-y-3">
            {BADGE_GROUPS.map((group) => {
              const list = badges.filter((b) => badgeGroup(b) === group.key);
              if (list.length === 0) return null;
              return (
                <div key={group.key}>
                  <p className="text-xs font-medium text-ink-subtle mb-1">{group.title}</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {list.map((b) => (
                      <li key={b.code} className="flex items-center gap-2 min-w-0">
                        <BadgeMedal badge={b} size="sm" />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1 text-sm font-medium text-ink break-words">
                            {b.name}
                            {b.tier && <TierBadge tier={b.tier} />}
                          </span>
                          {b.refKey && <span className="block text-xs text-ink-subtle break-words">{b.refLabel ?? b.refKey}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Évaluations publiées" className="space-y-3">
        <h3 className="text-sm font-semibold text-ink">
          Évaluations publiées{" "}
          <span className="font-normal text-ink-subtle">
            · {formatScore(reviews.overall)} ({reviews.count.toLocaleString("fr-FR")} avis)
          </span>
        </h3>
        <ReviewScores criteria={VOLUNTEER_CRITERIA} values={reviews.criteria} />
        {reviews.count > 0 && <ReviewList eventId={eventId} volunteerId={profile.volunteer.id} />}
      </section>
    </>
  );
}

const Stat = ({ label, value }: { label: string; value: number }) => (
  <div>
    <dt className="text-xs text-ink-subtle">{label}</dt>
    <dd className="font-semibold text-ink tabular-nums">{value.toLocaleString("fr-FR")}</dd>
  </div>
);

/** Avis publiés reçus par le bénévole (5 par page) et ses réponses ; texte, jamais HTML. */
function ReviewList({ eventId, volunteerId }: { eventId: number; volunteerId: number }) {
  const list = useVolunteerReviewsInEvent(eventId, volunteerId);
  if (list.isPending) return <LoadingState label="Chargement des évaluations…" />;
  if (list.isError && !list.data)
    return <Alert>{getApiErrorMessage(list.error, "Impossible de charger les évaluations.")}</Alert>;
  const items = list.data!.pages.flatMap((p) => p.items);
  return (
    <>
      <ul className="space-y-2">
        {items.map((r) => (
          <li key={r.id} className="rounded-xl border border-line p-3 space-y-2">
            <p className="flex flex-wrap justify-between gap-2 text-xs text-ink-subtle">
              <span className="font-medium text-ink">{r.organization.name}</span>
              <span>{formatMonth(r.publishedMonth)}</span>
            </p>
            <ReviewScores criteria={VOLUNTEER_CRITERIA} values={r.criteria} />
            {r.comment && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.comment}</p>}
            {r.response && "body" in r.response && (
              <div className="rounded-lg bg-surface-muted p-2">
                <p className="flex items-center gap-1 text-xs font-medium text-ink mb-1">
                  <MessageSquareReply className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                  Réponse du bénévole
                </p>
                <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.response.body}</p>
              </div>
            )}
            {r.response && !("body" in r.response) && (
              <p className="text-xs text-ink-subtle">Réponse du bénévole masquée par la modération.</p>
            )}
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            Afficher plus
          </Button>
        </div>
      )}
    </>
  );
}
