import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRightLeft, Check, Mail, X } from "lucide-react";
import PageHeader from "../components/Header";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import UiEmptyState from "../components/ui/EmptyState";
import LoadingState from "../components/ui/LoadingState";
import EmailNotVerifiedAlert from "../components/EmailNotVerifiedAlert";
import {
  useAcceptInvitation,
  useAcceptTransfer,
  useDeclineInvitation,
  useDeclineTransfer,
  useMyInvitations,
  useMyTransfers,
} from "../services/hooks/use-club.service";
import { getApiErrorMessage, isEmailNotVerifiedError } from "../services/utils/api-error";
import { useAuthStore } from "../store/auth.store";
import type { MembershipAccepted } from "../interfaces/Club";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const personName = (person: { first_name: string | null; last_name: string | null }) =>
  [person.first_name, person.last_name].filter(Boolean).join(" ") || "Un membre";

type PendingAction = { kind: "invitation" | "transfer"; id: number; decision: "accept" | "decline" };

/**
 * Invitations reçues (devenir gestionnaire) et demandes de transfert de propriété.
 * Accessible à tout utilisateur connecté : un gestionnaire invité peut être bénévole.
 */
const InvitationsPage = () => {
  const navigate = useNavigate();
  const invitations = useMyInvitations();
  const transfers = useMyTransfers();
  const acceptInvitation = useAcceptInvitation();
  const declineInvitation = useDeclineInvitation();
  const acceptTransfer = useAcceptTransfer();
  const declineTransfer = useDeclineTransfer();

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  // 403 EMAIL_NOT_VERIFIED à l'acceptation d'une invitation : explication + renvoi de l'e-mail
  const [verificationRequired, setVerificationRequired] = useState(false);
  const emailNotVerified = useAuthStore((state) => state.user?.emailVerified === false);
  const setEmailVerified = useAuthStore((state) => state.setEmailVerified);

  const run = (action: PendingAction, organizationName: string) => {
    setError("");
    setSuccess("");
    setVerificationRequired(false);
    setPending(action);
    const request: Promise<MembershipAccepted | void> =
      action.kind === "invitation"
        ? action.decision === "accept"
          ? acceptInvitation.mutateAsync(action.id)
          : declineInvitation.mutateAsync(action.id)
        : action.decision === "accept"
          ? acceptTransfer.mutateAsync(action.id)
          : declineTransfer.mutateAsync(action.id);

    request
      .then((result) => {
        if (result) {
          // Acceptation : direction la page de gestion de l'association rejointe
          navigate(`/club/${result.organizationId}/gestion`);
          return;
        }
        setSuccess(
          action.kind === "invitation"
            ? `Invitation de « ${organizationName} » refusée.`
            : `Transfert de propriété de « ${organizationName} » refusé.`,
        );
      })
      .catch((err: unknown) => {
        if (isEmailNotVerifiedError(err)) {
          setVerificationRequired(true);
          setEmailVerified(false); // session éventuellement périmée : affiche aussi le bandeau
          return;
        }
        setError(getApiErrorMessage(err, "L'action a échoué. Réessayez."));
      })
      .finally(() => setPending(null));
  };

  const isBusy = (kind: PendingAction["kind"], id: number, decision: PendingAction["decision"]) =>
    pending?.kind === kind && pending.id === id && pending.decision === decision;

  const isLoading = invitations.isLoading || transfers.isLoading;
  const invitationList = invitations.data ?? [];
  const transferList = transfers.data ?? [];
  const isEmpty = !isLoading && invitationList.length === 0 && transferList.length === 0;

  return (
    <div className="min-h-full">
      <PageHeader
        title="Invitations"
        subtitle="Invitations à gérer une association et transferts de propriété reçus"
        maxWidth="max-w-3xl"
        backButton={{ label: "Retour" }}
      />

      <div className="max-w-3xl mx-auto px-4 py-6 sm:px-6 space-y-6">
        {error && <Alert>{error}</Alert>}
        {(verificationRequired || (emailNotVerified && invitationList.length > 0)) && (
          <EmailNotVerifiedAlert action="accepter une invitation" />
        )}
        {success && <Alert tone="success">{success}</Alert>}
        {(invitations.isError || transfers.isError) && (
          <Alert>Impossible de charger vos invitations. Rechargez la page ou réessayez plus tard.</Alert>
        )}

        {isLoading ? (
          <LoadingState label="Chargement de vos invitations…" />
        ) : isEmpty && !invitations.isError && !transfers.isError ? (
          <UiEmptyState
            icon={<Mail className="w-8 h-8" />}
            title="Aucune invitation en attente"
            description="Lorsqu'une association vous invitera à la gérer ou vous proposera d'en devenir propriétaire, la demande apparaîtra ici."
          />
        ) : (
          <>
            {transferList.length > 0 && (
              <section aria-labelledby="transfers-title">
                <h2 id="transfers-title" className="text-lg font-semibold text-ink mb-3">
                  Transferts de propriété
                </h2>
                <ul className="grid gap-3">
                  {transferList.map((transfer) => (
                    <Card as="li" elevated key={transfer.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0" aria-hidden="true">
                          <ArrowRightLeft className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-ink">
                            <span className="font-semibold">{personName(transfer.from_user)}</span> vous propose de devenir
                            propriétaire de <span className="font-semibold">{transfer.organization.name}</span>.
                          </p>
                          <p className="text-xs text-ink-subtle mt-0.5">
                            Demande du {formatDate(transfer.created_at)} · l'actuel propriétaire deviendra gestionnaire.
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<X className="w-4 h-4" aria-hidden="true" />}
                          loading={isBusy("transfer", transfer.id, "decline")}
                          disabled={pending !== null}
                          onClick={() => run({ kind: "transfer", id: transfer.id, decision: "decline" }, transfer.organization.name)}
                          aria-label={`Refuser le transfert de ${transfer.organization.name}`}
                        >
                          Refuser
                        </Button>
                        <Button
                          size="sm"
                          icon={<Check className="w-4 h-4" aria-hidden="true" />}
                          loading={isBusy("transfer", transfer.id, "accept")}
                          disabled={pending !== null}
                          onClick={() => run({ kind: "transfer", id: transfer.id, decision: "accept" }, transfer.organization.name)}
                          aria-label={`Accepter le transfert de ${transfer.organization.name}`}
                        >
                          Accepter
                        </Button>
                      </div>
                    </Card>
                  ))}
                </ul>
              </section>
            )}

            {invitationList.length > 0 && (
              <section aria-labelledby="invitations-title">
                <h2 id="invitations-title" className="text-lg font-semibold text-ink mb-3">
                  Invitations à gérer une association
                </h2>
                <ul className="grid gap-3">
                  {invitationList.map((invitation) => (
                    <Card as="li" elevated key={invitation.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
                          <Mail className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-ink">
                            <span className="font-semibold">{personName(invitation.invited_by)}</span> vous invite à
                            gérer <span className="font-semibold">{invitation.organization.name}</span>.
                          </p>
                          <p className="text-xs text-ink-subtle mt-0.5">
                            Reçue le {formatDate(invitation.created_at)} · expire le {formatDate(invitation.expires_at)}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<X className="w-4 h-4" aria-hidden="true" />}
                          loading={isBusy("invitation", invitation.id, "decline")}
                          disabled={pending !== null}
                          onClick={() => run({ kind: "invitation", id: invitation.id, decision: "decline" }, invitation.organization.name)}
                          aria-label={`Refuser l'invitation de ${invitation.organization.name}`}
                        >
                          Refuser
                        </Button>
                        <Button
                          size="sm"
                          icon={<Check className="w-4 h-4" aria-hidden="true" />}
                          loading={isBusy("invitation", invitation.id, "accept")}
                          disabled={pending !== null}
                          onClick={() => run({ kind: "invitation", id: invitation.id, decision: "accept" }, invitation.organization.name)}
                          aria-label={`Accepter l'invitation de ${invitation.organization.name}`}
                        >
                          Accepter
                        </Button>
                      </div>
                    </Card>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default InvitationsPage;
