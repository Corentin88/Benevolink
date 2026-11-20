import { useId, useState, type ReactNode } from "react";
import { Repeat, UserCog, UserMinus, UserPlus } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { Avatar } from "./ChatIdentity";
import { useCoOrganizers, useEventTransfers, useExclusions, useResponsibilityActions } from "../../services/hooks/use-chat.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import type { PublicIdentity } from "../../interfaces/Chat";
import { dateTimeLabel, displayName } from "../../utils/chat";

const TRANSFER_STATUS: Record<string, { label: string; tone: "warning" | "brand" | "neutral" }> = {
  pending: { label: "En attente de réponse", tone: "warning" },
  accepted: { label: "Acceptée", tone: "brand" },
  declined: { label: "Refusée", tone: "neutral" },
  cancelled: { label: "Annulée", tone: "neutral" },
  superseded: { label: "Remplacée", tone: "neutral" },
};

const PersonRow = ({ person, children }: { person: PublicIdentity; children?: ReactNode }) => (
  <li className="flex items-center gap-2 text-sm">
    <Avatar identity={person} size="sm" />
    <span className="min-w-0 flex-1 truncate font-medium text-ink">{displayName(person)}</span>
    {children}
  </li>
);

/**
 * Responsabilités d'un événement : organisateur principal, co-organisateurs, transfert.
 * Le co-organisateur n'agit que sur CET événement. Rien n'est affiché sans accès (403).
 */
const EventResponsibilitiesPanel = ({ eventId }: { eventId: number }) => {
  const query = useCoOrganizers(eventId);
  const data = query.data;
  const transfers = useEventTransfers(eventId, !!data?.canTransfer || !!data?.canManage);
  const actions = useResponsibilityActions(eventId);
  // Exclusions de l'événement (équipe) : une erreur 403 masque simplement la liste
  const exclusions = useExclusions(eventId, !!data);

  const [designee, setDesignee] = useState("");
  const [removing, setRemoving] = useState<(PublicIdentity & { since: string }) | null>(null);
  const [reason, setReason] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selectId = useId();
  const reasonId = useId();
  const removeTitleId = useId();
  const transferTitleId = useId();
  const transferSelectId = useId();

  if (query.isLoading || query.isError || !data) return null;

  const eligible = data.eligible ?? [];
  const transferCandidates = [
    ...eligible.filter((p) => p.kind === "member"),
    ...data.coOrganizers.filter((c) => !eligible.some((p) => p.userId === c.userId && p.kind === "member")),
  ];
  const pendingTransfer = transfers.data?.transfers.find((t) => t.status === "pending");

  const fail = (cause: unknown, fallback: string) => setError(getApiErrorMessage(cause, fallback));

  const designate = async () => {
    setError("");
    setNotice("");
    try {
      await actions.designate.mutateAsync(Number(designee));
      setDesignee("");
      setNotice("Co-organisateur désigné.");
    } catch (cause) {
      fail(cause, "La désignation a échoué.");
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setError("");
    setNotice("");
    try {
      await actions.remove.mutateAsync({ userId: removing.userId, reason: reason.trim() || undefined });
      setRemoving(null);
      setReason("");
      setNotice("Co-organisateur retiré.");
    } catch (cause) {
      fail(cause, "Le retrait a échoué.");
      setRemoving(null);
    }
  };

  const propose = async () => {
    setError("");
    setNotice("");
    try {
      await actions.propose.mutateAsync(Number(target));
      setTransferOpen(false);
      setTarget("");
      setNotice("Demande de transfert envoyée. Elle prend effet si la personne l'accepte.");
    } catch (cause) {
      fail(cause, "Le transfert n'a pas pu être proposé.");
      setTransferOpen(false);
    }
  };

  const cancelTransfer = async (id: number) => {
    setError("");
    try {
      await actions.cancel.mutateAsync(id);
      setNotice("Demande de transfert annulée.");
    } catch (cause) {
      fail(cause, "L'annulation a échoué.");
    }
  };

  return (
    <section aria-label="Responsabilités de l'événement" className="rounded-xl border border-line bg-gray-50/60 p-3 sm:p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <UserCog className="h-4 w-4 text-brand-600" aria-hidden="true" />
        Responsabilités
      </h3>
      <p className="mt-1 text-xs text-ink-muted">
        Un co-organisateur gère les missions, les candidatures, les présences, les évaluations et la conversation de cet
        événement seulement : il n'a aucun droit sur l'association ni sur ses autres événements.
      </p>

      {notice && <Alert className="mt-3" tone="success">{notice}</Alert>}
      {error && <Alert className="mt-3">{error}</Alert>}

      <ul className="mt-3 flex flex-col gap-2" aria-label="Organisateurs de l'événement">
        {data.principal && (
          <PersonRow person={data.principal}>
            <Badge tone="brand">Organisateur principal</Badge>
          </PersonRow>
        )}
        {data.coOrganizers.map((person) => (
          <PersonRow key={person.userId} person={person}>
            <Badge tone="info">Co-organisateur</Badge>
            {data.canManage && (
              <Button
                size="sm"
                variant="ghost"
                icon={<UserMinus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setReason("");
                  setRemoving(person);
                }}
                aria-label={`Retirer ${displayName(person)} des co-organisateurs`}
              >
                Retirer
              </Button>
            )}
          </PersonRow>
        ))}
        {data.coOrganizers.length === 0 && <li className="text-sm text-ink-muted">Aucun co-organisateur.</li>}
      </ul>

      {data.canManage && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor={selectId} className="mb-1 block text-xs font-medium text-ink-muted">
              Désigner un co-organisateur
            </label>
            <select
              id={selectId}
              value={designee}
              onChange={(event) => setDesignee(event.target.value)}
              className="h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            >
              <option value="">{eligible.length === 0 ? "Aucune personne éligible" : "Choisir une personne…"}</option>
              {eligible.map((person) => (
                <option key={`${person.kind}-${person.userId}`} value={person.userId}>
                  {displayName(person)} — {person.kind === "member" ? "membre de l'association" : "bénévole affecté"}
                </option>
              ))}
            </select>
          </div>
          <Button
            icon={<UserPlus className="h-4 w-4" />}
            disabled={!designee}
            loading={actions.designate.isPending}
            onClick={designate}
          >
            Désigner
          </Button>
        </div>
      )}

      {data.canTransfer && (
        <div className="mt-3">
          <Button
            variant="secondary"
            size="sm"
            icon={<Repeat className="h-3.5 w-3.5" />}
            onClick={() => setTransferOpen(true)}
            disabled={!!pendingTransfer}
          >
            Transférer la responsabilité principale
          </Button>
          {pendingTransfer && (
            <p className="mt-1 text-xs text-ink-muted">Une demande est déjà en attente : annulez-la pour en proposer une autre.</p>
          )}
        </div>
      )}

      {(transfers.data?.transfers.length ?? 0) > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-ink-muted">Historique des transferts</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {transfers.data!.transfers.map((t) => {
              const meta = TRANSFER_STATUS[t.status] ?? TRANSFER_STATUS.cancelled;
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-2 text-ink-muted">
                  <span>
                    {displayName(t.from)} → {displayName(t.to)} · {dateTimeLabel(t.createdAt)}
                  </span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {t.status === "pending" && data.canTransfer && (
                    <Button size="sm" variant="ghost" loading={actions.cancel.isPending} onClick={() => cancelTransfer(t.id)}>
                      Annuler la demande
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {(exclusions.data?.length ?? 0) > 0 && (
        <section className="mt-3 text-sm" aria-label="Personnes exclues de l'événement">
          <h4 className="font-medium text-ink">Personnes exclues de l'événement</h4>
          <ul className="mt-2 flex flex-col gap-2">
            {exclusions.data!.map((item) => (
              <li key={item.id} className="rounded-lg border border-line bg-surface p-2">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{displayName(item.user)}</span>
                  <Badge tone={item.active ? "danger" : "neutral"}>{item.active ? "Exclusion en vigueur" : "Exclusion levée"}</Badge>
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  Exclu le {dateTimeLabel(item.createdAt)}
                  {item.liftedAt ? ` · levée le ${dateTimeLabel(item.liftedAt)}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs text-ink-muted [overflow-wrap:anywhere]">Motif : {item.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.history.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-ink-muted">Historique des désignations</summary>
          <ul className="mt-2 flex flex-col gap-1.5 text-ink-muted">
            {data.history.map((entry) => (
              <li key={entry.id}>
                <span className="text-ink">{displayName(entry.user)}</span> — désigné le {dateTimeLabel(entry.designatedAt)}
                {entry.removedAt && (
                  <>
                    , retiré le {dateTimeLabel(entry.removedAt)}
                    {entry.automatic ? " (automatiquement)" : ""}
                    {entry.removalReason ? ` · ${entry.removalReason}` : ""}
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <Modal
        isOpen={removing !== null}
        onClose={() => !actions.remove.isPending && setRemoving(null)}
        labelledBy={removeTitleId}
        flush
        dismissible={!actions.remove.isPending}
      >
        <ModalHeader
          titleId={removeTitleId}
          title="Retirer ce co-organisateur ?"
          subtitle={removing ? displayName(removing) : undefined}
          onClose={() => setRemoving(null)}
        />
        <ModalBody className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">Il perdra immédiatement l'accès à la gestion et à la conversation d'équipe de cet événement.</p>
          <div>
            <label htmlFor={reasonId} className="mb-1 block text-sm font-medium text-ink">
              Motif (facultatif)
            </label>
            <textarea
              id={reasonId}
              value={reason}
              maxLength={500}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              className="w-full resize-y rounded-xl border border-line-strong bg-surface p-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={() => setRemoving(null)} disabled={actions.remove.isPending}>
            Annuler
          </Button>
          <Button variant="danger" fullWidth loading={actions.remove.isPending} onClick={confirmRemove}>
            Retirer
          </Button>
        </ModalFooter>
      </Modal>

      <Modal
        isOpen={transferOpen}
        onClose={() => !actions.propose.isPending && setTransferOpen(false)}
        labelledBy={transferTitleId}
        flush
        dismissible={!actions.propose.isPending}
      >
        <ModalHeader titleId={transferTitleId} title="Transférer la responsabilité principale" onClose={() => setTransferOpen(false)} />
        <ModalBody className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">
            La personne choisie reçoit une demande. Vous restez organisateur principal tant qu'elle ne l'a pas acceptée.
          </p>
          <div>
            <label htmlFor={transferSelectId} className="mb-1 block text-sm font-medium text-ink">
              Nouvel organisateur principal
            </label>
            <select
              id={transferSelectId}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className="h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            >
              <option value="">{transferCandidates.length === 0 ? "Aucune personne éligible" : "Choisir une personne…"}</option>
              {transferCandidates.map((person) => (
                <option key={person.userId} value={person.userId}>
                  {displayName(person)}
                </option>
              ))}
            </select>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={() => setTransferOpen(false)} disabled={actions.propose.isPending}>
            Annuler
          </Button>
          <Button fullWidth disabled={!target} loading={actions.propose.isPending} onClick={propose}>
            Envoyer la demande
          </Button>
        </ModalFooter>
      </Modal>
    </section>
  );
};

export default EventResponsibilitiesPanel;
