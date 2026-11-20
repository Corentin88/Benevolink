import { useState } from "react";
import { Repeat } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useMyTransfers, useTransferAnswer } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { PendingTransfer } from "../../interfaces/Chat";
import { dateTimeLabel, displayName } from "../../utils/chat";

type Pending = { transfer: PendingTransfer; action: "accept" | "decline" } | null;

const STALE_CODES = new Set(["TRANSFER_STALE", "TRANSFER_NOT_PENDING"]);

/** Demandes de transfert de la responsabilité principale reçues (ancre `#transferts`). Masquée si vide. */
const PendingTransfersSection = () => {
  const query = useMyTransfers();
  const answer = useTransferAnswer();
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const transfers = query.data ?? [];
  if (transfers.length === 0 && !notice && !error) return <span id="transferts" />;

  const confirm = async () => {
    if (!pending) return;
    setError("");
    setNotice("");
    try {
      if (pending.action === "accept") await answer.accept.mutateAsync(pending.transfer.id);
      else await answer.decline.mutateAsync(pending.transfer.id);
      setNotice(
        pending.action === "accept"
          ? "Vous êtes désormais organisateur principal de cet événement."
          : "Demande refusée.",
      );
    } catch (cause) {
      const code = getApiErrorCode(cause);
      setError(
        code && STALE_CODES.has(code)
          ? "Cette demande n'est plus valable (annulée, déjà traitée ou remplacée par une autre). La liste a été actualisée."
          : getApiErrorMessage(cause, "La réponse n'a pas pu être enregistrée."),
      );
    } finally {
      setPending(null);
    }
  };

  return (
    <section id="transferts" aria-label="Demandes de transfert de responsabilité" className="flex flex-col gap-3">
      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {transfers.map((transfer) => (
        <Card key={transfer.id} elevated className="flex flex-col gap-3 border-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700" aria-hidden="true">
              <Repeat className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">
                {displayName(transfer.from)} vous propose de devenir organisateur principal de « {transfer.eventName ?? "cet événement"} ».
              </p>
              <p className="text-xs text-ink-subtle">Demande du {dateTimeLabel(transfer.createdAt)}</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" onClick={() => setPending({ transfer, action: "decline" })}>
              Refuser
            </Button>
            <Button size="sm" onClick={() => setPending({ transfer, action: "accept" })}>
              Accepter
            </Button>
          </div>
        </Card>
      ))}

      <ConfirmDialog
        isOpen={pending !== null}
        title={pending?.action === "accept" ? "Accepter la responsabilité principale ?" : "Refuser cette demande ?"}
        message={
          pending?.action === "accept"
            ? "Vous deviendrez organisateur principal de cet événement : vous pourrez désigner des co-organisateurs et transférer la responsabilité."
            : "L'organisateur actuel en sera informé et conservera la responsabilité."
        }
        confirmLabel={pending?.action === "accept" ? "Accepter" : "Refuser"}
        tone={pending?.action === "decline" ? "danger" : "brand"}
        loading={answer.accept.isPending || answer.decline.isPending}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </section>
  );
};

export default PendingTransfersSection;
