import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Bell, BookmarkCheck, Copy, Mail, Pencil, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import EmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import Modal from "../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../components/ui/ModalSections";
import SectionHeader from "../../components/ui/SectionHeader";
import { buttonClasses } from "../../components/ui/button.styles";
import type { SavedSearch, SavedSearchAlert } from "../../interfaces/Discovery";
import { useCategoryLabel } from "../../services/hooks/use-mission-category.service";
import { useSavedSearchActions, useSavedSearches } from "../../services/hooks/use-personal-space.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { ALERT_LABELS, criteriaToSearchQuery, listValue, summarizeCriteria } from "../../utils/criteria-summary";

export const MAX_SAVED_SEARCHES = 20;
const ALERTS: SavedSearchAlert[] = ["off", "immediate", "daily", "weekly"];

/** Nom et alerte d'une recherche enregistrée (numéro de version envoyé : conflit détecté par l'API). */
const EditDialog = ({
  search,
  onClose,
  onStale,
}: {
  search: SavedSearch;
  onClose: () => void;
  onStale: () => void;
}) => {
  const { update } = useSavedSearchActions();
  const titleId = useId();
  const [name, setName] = useState(search.name);
  const [alert, setAlert] = useState<SavedSearchAlert>(search.alert);
  const [alertEmail, setAlertEmail] = useState(search.alertEmail);
  const stale = getApiErrorCode(update.error) === "STALE_SAVED_SEARCH";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    update.mutate(
      { id: search.id, version: search.version, name: name.trim(), alert, alertEmail: alert === "off" ? false : alertEmail },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (getApiErrorCode(error) === "STALE_SAVED_SEARCH") onStale();
        },
      },
    );
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} dismissible={!update.isPending} size="lg" flush>
      <form onSubmit={submit} className="flex flex-col max-h-[90vh]">
        <ModalHeader titleId={titleId} title="Nom et alerte" onClose={onClose} />
        <ModalBody className="space-y-4">
          <label className="block">
            <span className="block text-sm font-medium text-ink mb-1">Nom de la recherche</span>
            <input
              className="input input-bordered w-full bg-surface text-ink"
              value={name}
              maxLength={80}
              required
              onChange={(e) => setName(e.target.value)}
              data-autofocus
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-ink mb-1">Alerte de nouveaux résultats</span>
            <select
              className="select select-bordered w-full bg-surface text-ink"
              value={alert}
              onChange={(e) => setAlert(e.target.value as SavedSearchAlert)}
            >
              {ALERTS.map((value) => (
                <option key={value} value={value}>
                  {ALERT_LABELS[value]}
                </option>
              ))}
            </select>
            <span className="block text-xs text-ink-muted mt-1">
              L&apos;alerte apparaît dans la cloche de notifications.
            </span>
          </label>
          <label className={`flex items-start gap-2 text-sm text-ink ${alert === "off" ? "opacity-60" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              className="checkbox checkbox-sm checkbox-success mt-0.5"
              checked={alert !== "off" && alertEmail}
              disabled={alert === "off"}
              onChange={(e) => setAlertEmail(e.target.checked)}
            />
            <span>
              Recevoir aussi l&apos;alerte par e-mail
              <span className="block text-xs text-ink-muted">Désactivé par défaut. Envoyé seulement à une adresse vérifiée.</span>
            </span>
          </label>
          {update.isError && (
            <Alert>
              {stale
                ? "Cette recherche a été modifiée entre-temps. La liste a été rechargée : vérifiez puis recommencez."
                : getApiErrorMessage(update.error, "Modification impossible.")}
            </Alert>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={onClose} disabled={update.isPending}>
            Annuler
          </Button>
          <Button type="submit" fullWidth loading={update.isPending} disabled={!name.trim()}>
            Enregistrer
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
};

const SavedSearchCard = ({
  search,
  atLimit,
  onEdit,
  onDelete,
  onError,
}: {
  search: SavedSearch;
  atLimit: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) => {
  const { duplicate, seen } = useSavedSearchActions();
  const categoryLabel = useCategoryLabel();
  const summary = summarizeCriteria(search.criteria, {
    categoryLabels: Object.fromEntries(listValue(search.criteria.categories).map((name) => [name, categoryLabel(name)])),
  });
  const query = criteriaToSearchQuery(search.criteria);

  return (
    <Card as="article" elevated data-cy="saved-search" className="space-y-3">
      <div className="flex flex-wrap items-start gap-2">
        <h2 className="flex-1 min-w-40 text-lg font-semibold text-ink break-words">{search.name}</h2>
        {search.newCount > 0 && (
          <Badge tone="brand" dot>
            {search.newCount > 1 ? `${search.newCount} nouveaux résultats` : "1 nouveau résultat"}
          </Badge>
        )}
      </div>

      {summary.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Critères">
          {summary.map((part) => (
            <li key={part}>
              <Badge tone="neutral" className="whitespace-normal">
                {part}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">Aucun critère : tous les événements.</p>
      )}

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <Bell className="w-3.5 h-3.5" aria-hidden="true" />
          Alerte : {ALERT_LABELS[search.alert]}
        </span>
        <span className="inline-flex items-center gap-1">
          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
          E-mail : {search.alert !== "off" && search.alertEmail ? "activé" : "désactivé"}
        </span>
      </p>

      <div className="flex flex-wrap gap-2">
        <Link
          to={`/recherche${query ? `?${query}` : ""}`}
          className={buttonClasses({ variant: "primary", size: "sm" })}
          onClick={() => seen.mutate(search.id)}
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          Voir les résultats
        </Link>
        <Link
          to={`/recherche?${criteriaToSearchQuery(search.criteria, { saved: String(search.id) })}`}
          className={buttonClasses({ variant: "secondary", size: "sm" })}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          Modifier les critères
        </Link>
        <Button variant="secondary" size="sm" icon={<Pencil className="w-4 h-4" aria-hidden="true" />} onClick={onEdit}>
          Renommer / alerte
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<Copy className="w-4 h-4" aria-hidden="true" />}
          loading={duplicate.isPending}
          disabled={atLimit}
          title={atLimit ? `Limite de ${MAX_SAVED_SEARCHES} recherches atteinte` : undefined}
          onClick={() =>
            duplicate.mutate(search.id, {
              onError: (error) =>
                onError(
                  getApiErrorCode(error) === "SAVED_SEARCH_LIMIT"
                    ? `Limite de ${MAX_SAVED_SEARCHES} recherches atteinte : supprimez-en une avant de dupliquer.`
                    : getApiErrorMessage(error, "Duplication impossible."),
                ),
            })
          }
        >
          Dupliquer
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Supprimer la recherche ${search.name}`}
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          onClick={onDelete}
        >
          Supprimer
        </Button>
      </div>
    </Card>
  );
};

/** « Mes recherches » : recherches enregistrées (≤ 20) avec alertes et nouveaux résultats. */
const MySearchesPage = () => {
  const { data, isLoading, isError, error, refetch } = useSavedSearches();
  const { remove, reload } = useSavedSearchActions();
  const [editing, setEditing] = useState<SavedSearch | null>(null);
  const [toDelete, setToDelete] = useState<SavedSearch | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const count = data?.length ?? 0;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <SectionHeader
        title="Mes recherches"
        description={
          <>
            Recherches enregistrées, privées.{" "}
            <span data-cy="saved-count" className="font-medium text-ink">
              {count}/{MAX_SAVED_SEARCHES}
            </span>
          </>
        }
        actions={
          <Link to="/recherche" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <Search className="w-4 h-4" aria-hidden="true" />
            Nouvelle recherche
          </Link>
        }
      />

      {message && <Alert>{message}</Alert>}
      {remove.isError && <Alert>{getApiErrorMessage(remove.error, "Suppression impossible.")}</Alert>}

      {isLoading ? (
        <LoadingState label="Chargement de vos recherches…" />
      ) : isError || !data ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger vos recherches.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          title="Aucune recherche enregistrée"
          description="Lancez une recherche puis enregistrez-la pour la retrouver et être prévenu des nouveaux résultats."
          icon={<BookmarkCheck className="w-8 h-8" />}
          action={{ label: "Rechercher des événements", to: "/recherche", icon: <Search className="w-5 h-5" aria-hidden="true" /> }}
        />
      ) : (
        <>
          {count >= MAX_SAVED_SEARCHES && (
            <Alert tone="warning">Limite de {MAX_SAVED_SEARCHES} recherches atteinte : supprimez-en une pour en enregistrer une autre.</Alert>
          )}
          <ul className="space-y-4">
            {data.map((search) => (
              <li key={search.id}>
                <SavedSearchCard
                  search={search}
                  atLimit={count >= MAX_SAVED_SEARCHES}
                  onEdit={() => {
                    setMessage(null);
                    setEditing(search);
                  }}
                  onDelete={() => setToDelete(search)}
                  onError={setMessage}
                />
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && (
        <EditDialog
          key={editing.id}
          search={editing}
          onClose={() => setEditing(null)}
          onStale={() => {
            setEditing(null);
            setMessage("Cette recherche a été modifiée ailleurs : la liste a été rechargée. Vérifiez puis recommencez.");
            reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Supprimer cette recherche ?"
        message={toDelete ? `« ${toDelete.name} » et ses alertes seront supprimées.` : undefined}
        confirmLabel="Supprimer"
        tone="danger"
        loading={remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() => toDelete && remove.mutate(toDelete.id, { onSettled: () => setToDelete(null) })}
      />
    </div>
  );
};

export default MySearchesPage;
