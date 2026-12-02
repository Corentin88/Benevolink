import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import type { FeedbackVolunteer } from "../../interfaces/Feedback";
import { useSaveVolunteerReview } from "../../services/hooks/use-feedback_organizator.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import { FeedbackOrganizatorApi } from "../../services/api/Feedback_organizator.api";
import { useLeaveWarning } from "../../components/images/useLeaveWarning";
import { draftComplete, draftDirty, filterVolunteers, retryAfterMs, type BoardFilters, type ReviewDraft } from "../../utils/review-board";
import type { CardResult } from "./VolunteerReviewCard";
import type { BatchState, Prepared } from "./CollectivePanel";
import { focusReviewCard, fullName, reviewPayload, savedDraft } from "./review-ui";

export type Mode = "individual" | "collective";

const SAVE_ERROR = "L'évaluation n'a pas pu être enregistrée.";
export const ALL_FILTERS: BoardFilters = { taskId: null, slotId: null, status: "all" };

/**
 * État et enregistrements de la page d'évaluation : brouillons par bénévole, résultats par carte,
 * annonces lecteur d'écran, parcours collectif (préparation, récapitulatif, lot). Deux chemins
 * d'enregistrement, volontairement distincts :
 *  - carte individuelle : dépôt (POST) ou modification avant révélation (PATCH, version) ;
 *  - lot collectif : un POST par bénévole, sans relecture entre deux appels, un seul nouvel
 *    essai après l'attente demandée par l'API sur 429 ; listes relues une fois à la fin.
 */
export function useReviewBoard(eventId: number, volunteers: FeedbackVolunteer[]) {
  const save = useSaveVolunteerReview(eventId);
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<BoardFilters>(ALL_FILTERS);
  const [drafts, setDrafts] = useState<Record<number, ReviewDraft>>({});
  const [results, setResults] = useState<Record<number, CardResult>>({});
  const [savingIds, setSavingIds] = useState<number[]>([]);
  const [announce, setAnnounce] = useState("");
  const [mode, setMode] = useState<Mode>("individual");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [batch, setBatch] = useState<BatchState | null>(null);
  const [running, setRunning] = useState(false);
  // Remonte le formulaire collectif (sélection et notes communes) après un lot terminé
  const [collectiveKey, setCollectiveKey] = useState(0);

  const visible = useMemo(() => filterVolunteers(volunteers, filters), [volunteers, filters]);
  const draftOf = (v: FeedbackVolunteer) => drafts[v.id] ?? savedDraft(v);
  const isDirty = (v: FeedbackVolunteer) => drafts[v.id] !== undefined && draftDirty(drafts[v.id], v.review);
  const dirtyCount = volunteers.filter(isDirty).length;
  const ready = visible.filter((v) => (v.canSubmit || v.canEdit) && isDirty(v) && draftComplete(draftOf(v)));
  useLeaveWarning(dirtyCount > 0);

  const setDraft = (id: number, draft: ReviewDraft) => setDrafts((d) => ({ ...d, [id]: draft }));
  const dropDrafts = (ids: number[]) =>
    setDrafts((d) => {
      const rest = { ...d };
      for (const id of ids) delete rest[id];
      return rest;
    });

  /** Enregistre un bénévole ; vrai si l'API a accepté. Les autres cartes ne sont pas touchées. */
  const saveOne = async (v: FeedbackVolunteer): Promise<boolean> => {
    const draft = draftOf(v);
    if (!draftComplete(draft)) return false;
    setSavingIds((ids) => [...ids, v.id]);
    setResults((r) => ({ ...r, [v.id]: {} }));
    try {
      const saved = await save.mutateAsync({
        userId: v.id,
        payload: reviewPayload(draft),
        existing: v.review ? { id: v.review.id, version: v.review.version } : undefined,
      });
      const ok = saved.status === "published" ? "Évaluation enregistrée et publiée." : "Évaluation enregistrée.";
      setResults((r) => ({ ...r, [v.id]: { ok } }));
      dropDrafts([v.id]);
      setAnnounce(`${v.first_name} ${v.last_name} : ${ok}`);
      return true;
    } catch (e) {
      const error = getApiErrorMessage(e, SAVE_ERROR);
      setResults((r) => ({ ...r, [v.id]: { error } }));
      setAnnounce(`${v.first_name} ${v.last_name} : ${error}`);
      return false;
    } finally {
      setSavingIds((ids) => ids.filter((x) => x !== v.id));
    }
  };

  const nextAfter = (v: FeedbackVolunteer) => {
    const index = visible.findIndex((x) => x.id === v.id);
    return visible.slice(index + 1).find((x) => x.canSubmit || x.canEdit) ?? null;
  };

  const saveAndMaybeNext = async (v: FeedbackVolunteer, next: boolean) => {
    const target = next ? nextAfter(v) : null;
    const ok = await saveOne(v);
    if (ok && target) focusReviewCard(target.id, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  };

  const saveReady = async () => {
    let ok = 0;
    for (const v of ready) if (await saveOne(v)) ok++;
    const failed = ready.length - ok;
    setAnnounce(
      failed === 0
        ? `${ok} évaluation${ok > 1 ? "s" : ""} enregistrée${ok > 1 ? "s" : ""}.`
        : `${ok} enregistrée${ok > 1 ? "s" : ""}, ${failed} en erreur : voir les cartes concernées.`,
    );
  };

  /** Lot collectif : POST seul (jamais de mise à jour d'un avis existant), un nouvel essai sur 429. */
  const persist = async (v: FeedbackVolunteer): Promise<string | null> => {
    const payload = reviewPayload(draftOf(v));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await FeedbackOrganizatorApi.createReview(eventId, v.id, payload);
        dropDrafts([v.id]);
        return null;
      } catch (e) {
        if (getApiErrorStatus(e) === 429 && attempt === 0) {
          const header = isAxiosError(e) ? e.response?.headers?.["retry-after"] : undefined;
          await new Promise((resolve) => setTimeout(resolve, retryAfterMs(header)));
          continue;
        }
        return getApiErrorMessage(e, SAVE_ERROR);
      }
    }
    return "Trop de demandes : réessayez dans une minute.";
  };

  const refreshAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["feedback", eventId] }),
      queryClient.invalidateQueries({ queryKey: ["feedback", "notifications"] }),
    ]);

  /** Bénévoles du récapitulatif encore à enregistrer (données à jour : aucun doublon à la reprise). */
  const preparedReady = (ids: number[]) => volunteers.filter((v) => ids.includes(v.id) && v.canSubmit && draftComplete(draftOf(v)));

  const confirmCollective = async () => {
    if (!prepared || running) return;
    const list = preparedReady(prepared.ids);
    setRunning(true);
    setBatch({ done: 0, total: list.length, failed: [] });
    const failed: string[] = [];
    let done = 0;
    for (const v of list) {
      const error = await persist(v);
      if (error) {
        failed.push(`${fullName(v)} (${error})`);
        setResults((r) => ({ ...r, [v.id]: { error } }));
      } else done++;
      setBatch({ done, total: list.length, failed: [...failed] });
    }
    await refreshAll();
    setRunning(false);
    setAnnounce(
      failed.length === 0
        ? `${done} évaluation${done > 1 ? "s" : ""} enregistrée${done > 1 ? "s" : ""}.`
        : `${done} enregistrée${done > 1 ? "s" : ""}, ${failed.length} en erreur.`,
    );
  };

  const applyCollective = (p: Prepared) => {
    setDrafts((d) => {
      const next = { ...d };
      for (const vid of p.ids) next[vid] = { scores: { ...p.scores }, comment: p.comment };
      return next;
    });
    setBatch(null);
    setPrepared(p);
  };

  const leaveRecap = () => {
    // Les évaluations préparées non enregistrées sont abandonnées (aucune sauvegarde implicite)
    if (prepared) dropDrafts(prepared.ids);
    if (batch && !running) setCollectiveKey((k) => k + 1);
    setPrepared(null);
    setBatch(null);
  };

  const personalize = (vid: number) => {
    setMode("individual");
    setFilters((f) => ({ ...f, status: "todo" }));
    setTimeout(() => focusReviewCard(vid), 0);
  };

  /** Brouillons, résultats et parcours collectif remis à zéro (changement d'événement). */
  const reset = () => {
    setDrafts({});
    setResults({});
    setPrepared(null);
    setBatch(null);
    setFilters(ALL_FILTERS);
  };

  return {
    filters,
    setFilters,
    mode,
    setMode,
    visible,
    ready,
    dirtyCount,
    draftOf,
    isDirty,
    setDraft,
    results,
    savingIds,
    announce,
    nextAfter,
    saveAndMaybeNext,
    saveReady,
    prepared,
    batch,
    running,
    collectiveKey,
    preparedReady,
    confirmCollective,
    applyCollective,
    leaveRecap,
    personalize,
    reset,
  };
}
