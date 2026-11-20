import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useForm, useWatch } from "react-hook-form";
import { Building2, Trash2 } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { DELETE_CONFIRMATION_WORD } from "../../interfaces/Account";
import { useDeleteAccount, useDeletionPreview } from "../../services/hooks/use-account.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

const inputClass = "input input-bordered w-full bg-surface text-ink";

const STATUS_LABELS = { active: "Active", archived: "Archivée", suspended: "Suspendue" } as const;

interface DeleteForm {
  currentPassword: string;
  confirmation: string;
  archiveOwnedOrganizations: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Suppression du compte (BL-IDENT-04) : l'API anonymise le compte, retire les engagements à
 * venir et conserve l'historique sans donnée personnelle. Le propriétaire d'une association
 * active doit d'abord la transférer ou choisir explicitement de l'archiver.
 */
const DeleteAccountSection = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data: preview, isLoading, isError, error } = useDeletionPreview(open);
  const remove = useDeleteAccount();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<DeleteForm>({
    defaultValues: { currentPassword: "", confirmation: "", archiveOwnedOrganizations: false },
  });

  const toResolve = preview?.ownedOrganizations.filter((o) => o.requiresResolution) ?? [];
  const blocked = toResolve.filter((o) => o.upcomingPublishedEvents > 0);
  const archiveChecked = useWatch({ control, name: "archiveOwnedOrganizations" });
  const canSubmit = toResolve.length === 0 || (archiveChecked && blocked.length === 0);

  const onSubmit = (values: DeleteForm) =>
    remove.mutate(
      {
        currentPassword: values.currentPassword,
        confirmation: values.confirmation.trim(),
        ...(toResolve.length ? { archiveOwnedOrganizations: values.archiveOwnedOrganizations } : {}),
      },
      { onSuccess: () => navigate("/", { replace: true }) },
    );

  return (
    <Card elevated as="section">
      <SectionHeader as="h2" className="!mb-2" title="Supprimer mon compte" />
      <p className="text-sm text-ink-muted mb-4">
        Vos données personnelles sont effacées et vous ne pourrez plus vous connecter. L&apos;historique de vos missions
        passées est conservé de façon anonyme pour les associations concernées.
      </p>

      {!open ? (
        <Button variant="danger-soft" icon={<Trash2 className="w-4 h-4" aria-hidden="true" />} onClick={() => setOpen(true)}>
          Préparer la suppression
        </Button>
      ) : isLoading ? (
        <LoadingState label="Analyse de votre compte…" className="py-6" />
      ) : isError || !preview ? (
        <Alert>{getApiErrorMessage(error, "Impossible de préparer la suppression du compte.")}</Alert>
      ) : preview.isAdmin ? (
        <Alert tone="warning" title="Compte administrateur protégé">
          Un compte administrateur ne peut pas être supprimé. Le rôle administrateur doit d&apos;abord être retiré par un
          autre administrateur.
        </Alert>
      ) : (
        <div className="space-y-4">
          <ul className="list-disc pl-5 space-y-1 text-sm text-ink-muted">
            <li>Profil, coordonnées, adresse, photo, compétences et centres d&apos;intérêt : effacés.</li>
            <li>Favoris, associations suivies, recherches enregistrées, lieux, historique de recherche et préférences : effacés.</li>
            {preview.managedOrganizations.length > 0 && (
              <li>
                Rôle de gestionnaire retiré : {preview.managedOrganizations.map((o) => o.name).join(", ")}.
              </li>
            )}
            {(preview.upcomingAssignments > 0 || preview.pendingApplications > 0) && (
              <li>
                Engagements à venir annulés : {plural(preview.upcomingAssignments, "mission")},{" "}
                {plural(preview.pendingApplications, "candidature")}.
              </li>
            )}
            {preview.pastMissions > 0 && (
              <li>{plural(preview.pastMissions, "mission passée")} conservée(s) sans vos données personnelles.</li>
            )}
            <li>Invitations et transferts de propriété en attente : annulés.</li>
          </ul>

          {preview.ownedOrganizations.length > 0 && (
            <div className="rounded-xl border border-line p-3 space-y-2">
              <p className="text-sm font-medium text-ink">Associations dont vous êtes propriétaire</p>
              <ul className="space-y-2">
                {preview.ownedOrganizations.map((org) => (
                  <li key={org.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <Building2 className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
                    <span className="text-ink">{org.name}</span>
                    <Badge tone={org.status === "active" ? "brand" : "neutral"}>{STATUS_LABELS[org.status]}</Badge>
                    {org.pendingTransfer && <Badge tone="info">Transfert en attente</Badge>}
                    {org.requiresResolution && (
                      <Link
                        to={`/club/${org.id}/gestion`}
                        className="text-brand-700 font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
                      >
                        Transférer la propriété
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              {toResolve.length > 0 && (
                <>
                  <p className="text-xs text-ink-muted">
                    Une association active doit être transférée (transfert accepté par le destinataire) ou archivée avant
                    la suppression. Une association archivée reste rattachée à un compte anonymisé.
                  </p>
                  {blocked.length > 0 ? (
                    <Alert tone="warning">
                      Archivage impossible pour {blocked.map((o) => o.name).join(", ")} : des événements publiés sont à
                      venir. Transférez la propriété ou attendez la fin de ces événements.
                    </Alert>
                  ) : (
                    <label className="flex items-start gap-2 text-sm text-ink">
                      <input type="checkbox" className="checkbox checkbox-sm mt-0.5" {...register("archiveOwnedOrganizations")} />
                      <span>Archiver mes associations actives lors de la suppression du compte.</span>
                    </label>
                  )}
                </>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
            <label className="block">
              <span className="block text-sm font-medium text-ink mb-1">Mot de passe actuel</span>
              <input
                type="password"
                autoComplete="current-password"
                className={inputClass}
                aria-invalid={!!errors.currentPassword}
                {...register("currentPassword", { required: "Mot de passe obligatoire." })}
              />
              {errors.currentPassword && (
                <span role="alert" className="block text-xs text-red-700 mt-1">
                  {errors.currentPassword.message}
                </span>
              )}
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-ink mb-1">
                Saisissez <strong>{DELETE_CONFIRMATION_WORD}</strong> pour confirmer
              </span>
              <input
                type="text"
                autoComplete="off"
                className={inputClass}
                aria-invalid={!!errors.confirmation}
                {...register("confirmation", {
                  validate: (v) => v.trim() === DELETE_CONFIRMATION_WORD || `Saisissez ${DELETE_CONFIRMATION_WORD}.`,
                })}
              />
              {errors.confirmation && (
                <span role="alert" className="block text-xs text-red-700 mt-1">
                  {errors.confirmation.message}
                </span>
              )}
            </label>
            {remove.isError && (
              <Alert>{getApiErrorMessage(remove.error, "La suppression du compte a échoué.")}</Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="danger"
                loading={remove.isPending}
                disabled={!canSubmit}
                icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
              >
                Supprimer définitivement mon compte
              </Button>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Annuler
              </Button>
            </div>
          </form>
        </div>
      )}
    </Card>
  );
};

export default DeleteAccountSection;
