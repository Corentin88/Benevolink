import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import { useFeedbackOrganizator, useNotifications } from "../../services/hooks/use-feedback_organizator.service";
import ErrorPage from "../../components/error/erreur403";
import PageHeader from "../../components/Header";
import Button from "../../components/ui/Button";
import { boardProgress, collectiveCandidates, collectiveExcluded, missionOptions } from "../../utils/review-board";
import VolunteerReviewCard from "./VolunteerReviewCard";
import CollectivePanel from "./CollectivePanel";
import ReviewModeSwitch from "./ReviewModeSwitch";
import ReviewFiltersPanel from "./ReviewFiltersPanel";
import { scopeOf } from "./review-ui";
import { useReviewBoard } from "./useReviewBoard";

/**
 * Évaluation des bénévoles d'un événement (recette UX 3) : choix de l'événement, filtres par
 * mission, créneau et état, progression, saisie INDIVIDUELLE de chaque bénévole sur un même écran
 * (aucune note commune), enregistrement carte par carte ou des évaluations prêtes. Droits,
 * fenêtre, révélation différée et doublons : décidés par l'API à chaque enregistrement.
 */
export default function FeedbackPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const id = Number(eventId);
  const navigate = useNavigate();
  const { data, isLoading, isError } = useFeedbackOrganizator(id);
  const events = useNotifications();
  const volunteers = useMemo(() => data?.volunteers ?? [], [data]);
  const options = useMemo(() => missionOptions(volunteers), [volunteers]);
  const board = useReviewBoard(id, volunteers);
  const { filters, mode, visible, ready, prepared } = board;

  if (isLoading) return <div className="p-8 text-center text-ink-muted">Chargement...</div>;

  if (isError || !data) {
    return (
      <ErrorPage
        title="Accès refusé"
        message="Cet événement n'existe pas ou ne vous appartient pas."
        icon="🔒"
        fallbackTo="/notifications"
        fallbackLabel="Retour aux évaluations"
      />
    );
  }

  const progress = boardProgress(volunteers);
  const selectedTask = options.find((o) => o.taskId === filters.taskId) ?? null;
  const scope = { taskId: filters.taskId, slotId: filters.slotId };
  const candidates = collectiveCandidates(volunteers, scope);
  // Récapitulatif collectif ouvert : le groupe ne change plus sous les yeux de l'utilisateur
  const groupLocked = mode === "collective" && prepared !== null;

  const changeEvent = (value: string) => {
    if (!value || Number(value) === id) return;
    if (board.dirtyCount > 0 && !window.confirm("Des évaluations ne sont pas enregistrées. Changer d'événement quand même ?")) return;
    board.reset();
    navigate(`/feedback/${value}`);
  };

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-gray-50">
      <PageHeader
        title={data.event.name}
        subtitle="Évaluation des bénévoles"
        maxWidth="max-w-7xl"
        backButton={{ fallbackTo: "/notifications", label: "Retour aux évaluations" }}
      />
      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-xs text-sky-800">
          Une évaluation par bénévole pour l’événement, quel que soit le nombre de missions. Chaque bénévole est noté
          individuellement. L'évaluation reste confidentielle jusqu’à ce que le bénévole ait déposé la sienne, ou jusqu’à
          la fin du délai de 30 jours. Elle n’a aucun effet sur le karma ni sur les badges.
        </div>

        <ReviewModeSwitch mode={mode} disabled={board.running} onChange={board.setMode} />

        <ReviewFiltersPanel
          eventId={id}
          eventName={data.event.name}
          eventOptions={events.data ?? []}
          options={options}
          selectedTask={selectedTask}
          filters={filters}
          setFilters={board.setFilters}
          mode={mode}
          groupLocked={groupLocked}
          progress={progress}
          onChangeEvent={changeEvent}
        />

        <p role="status" aria-live="polite" className="sr-only">
          {board.announce}
        </p>

        {mode === "collective" && (
          <CollectivePanel
            key={`${board.collectiveKey}-${filters.taskId ?? 0}-${filters.slotId ?? 0}`}
            eventName={data.event.name}
            candidates={candidates}
            excludedInfo={collectiveExcluded(volunteers, scope)}
            scopeLabel={scopeOf(filters, selectedTask)}
            prepared={prepared}
            draftsReady={board.preparedReady}
            batch={board.batch}
            running={board.running}
            onApply={board.applyCollective}
            onBack={board.leaveRecap}
            onPersonalize={board.personalize}
            onConfirm={() => void board.confirmCollective()}
          />
        )}

        {mode === "individual" && ready.length > 1 && (
          <div className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5">
            <p className="text-sm text-ink">
              {ready.length} évaluations complètes ne sont pas encore enregistrées.
            </p>
            <Button size="sm" loading={board.savingIds.length > 0} onClick={board.saveReady} data-cy="review-save-ready">
              Enregistrer ces {ready.length} évaluations
            </Button>
          </div>
        )}

        {mode === "collective" ? null : volunteers.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-8">Aucune participation validée à évaluer pour cet événement.</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-8">Aucun bénévole ne correspond à ces filtres.</p>
        ) : (
          <div className="space-y-4">
            {visible.map((volunteer) => (
              <VolunteerReviewCard
                key={volunteer.id}
                volunteer={volunteer}
                draft={board.draftOf(volunteer)}
                dirty={board.isDirty(volunteer)}
                saving={board.savingIds.includes(volunteer.id)}
                result={board.results[volunteer.id]}
                hasNext={board.nextAfter(volunteer) !== null}
                onChange={(draft) => board.setDraft(volunteer.id, draft)}
                onSave={(next) => void board.saveAndMaybeNext(volunteer, next)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
