import { useId, useState } from "react";
import { Archive, Check, Pencil, Plus, RotateCcw, Shapes, Trash2, X } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Badge from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import ConfirmDialog from "../../../components/ui/ConfirmDialog";
import UiEmptyState from "../../../components/ui/EmptyState";
import FilterChips from "../../../components/ui/FilterChips";
import LoadingState from "../../../components/ui/LoadingState";
import SectionHeader from "../../../components/ui/SectionHeader";
import { fieldClasses } from "../../../components/tasks/TaskEditors";
import { AdminReputationApi, type AdminCategory } from "../../../services/api/AdminReputation.api";
import { useAdminCategories, useAdminMutation } from "../../../services/hooks/use-admin-reputation.service";
import { getApiErrorMessage } from "../../../services/utils/api-error";

type Filter = "active" | "archived" | "all";
type Pending = { kind: "archive" | "reactivate" | "delete"; category: AdminCategory } | null;

/**
 * Catégories de mission : l'identifiant (`name`) ne change jamais — missions, modèles, badges et
 * historique y restent rattachés. Un intitulé se corrige par le libellé d'affichage. Archivée :
 * plus proposée aux nouvelles missions. Suppression seulement si jamais utilisée.
 */
export default function MissionCategoriesAdminPage() {
  const { data = [], isPending, isError, error } = useAdminCategories();
  const [filter, setFilter] = useState<Filter>("active");
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [newName, setNewName] = useState("");
  const newId = useId();
  const create = useAdminMutation((name: string) => AdminReputationApi.createCategory({ name }));
  const update = useAdminMutation((v: { c: AdminCategory; label?: string | null; archived?: boolean }) =>
    AdminReputationApi.updateCategory(v.c.name, { label: v.label, archived: v.archived, version: v.c.version }),
  );
  const remove = useAdminMutation((c: AdminCategory) => AdminReputationApi.deleteCategory(c.name));
  const mutationError = create.error ?? update.error ?? remove.error;
  const shown = data.filter((c) => (filter === "all" ? true : filter === "archived" ? !!c.archived_at : !c.archived_at));

  const confirm = () => {
    if (!pending) return;
    const done = { onSuccess: () => setPending(null) };
    if (pending.kind === "delete") remove.mutate(pending.category, done);
    else update.mutate({ c: pending.category, archived: pending.kind === "archive" }, done);
  };

  return (
    <div className="max-w-3xl">
      <SectionHeader
        title="Catégories de missions"
        description="Classement des missions et des badges par catégorie. Les badges Bronze, Argent et Or de chaque catégorie sont générés automatiquement."
      />

      <Card elevated className="mb-5">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(newName.trim(), { onSuccess: () => setNewName("") });
          }}
        >
          <div className="flex-1">
            <label htmlFor={newId} className="block text-sm font-medium text-ink mb-1.5">
              Nouvelle catégorie
            </label>
            <input id={newId} maxLength={100} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex. Sécurité" className={fieldClasses} />
          </div>
          <Button type="submit" disabled={!newName.trim()} loading={create.isPending} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
            Ajouter
          </Button>
        </form>
      </Card>

      <div className="mb-4">
        <FilterChips
          label="Filtrer les catégories"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "active", label: "Actives", count: data.filter((c) => !c.archived_at).length },
            { value: "archived", label: "Archivées", count: data.filter((c) => c.archived_at).length },
            { value: "all", label: "Toutes", count: data.length },
          ]}
        />
      </div>

      {mutationError && <Alert className="mb-4">{getApiErrorMessage(mutationError, "L'opération a échoué.")}</Alert>}

      {isPending ? (
        <LoadingState label="Chargement des catégories…" />
      ) : isError ? (
        <Alert>{getApiErrorMessage(error, "Impossible de charger les catégories.")}</Alert>
      ) : shown.length === 0 ? (
        <UiEmptyState icon={<Shapes className="w-8 h-8" />} title="Aucune catégorie" description="Changez de filtre ou ajoutez une catégorie." />
      ) : (
        <Card as="ul" flush elevated className="divide-y divide-line">
          {shown.map((c) => (
            <li key={c.name} className="px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink break-words">{c.displayName}</span>
                {c.label && <span className="text-xs text-ink-subtle break-all">identifiant : {c.name}</span>}
                {c.archived_at && <Badge>Archivée</Badge>}
                <div className="flex flex-wrap gap-1 sm:ml-auto">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => {
                      setEditing(c.name);
                      setLabel(c.displayName);
                    }}
                  >
                    Libellé
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={c.archived_at ? <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> : <Archive className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setPending({ kind: c.archived_at ? "reactivate" : "archive", category: c })}
                  >
                    {c.archived_at ? "Réactiver" : "Archiver"}
                  </Button>
                  {c.deletable && (
                    <Button size="sm" variant="danger-soft" icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => setPending({ kind: "delete", category: c })}>
                      Supprimer
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-ink-subtle">
                {c.usage.tasks} mission(s) · {c.usage.presets} modèle(s) · {c.usage.skills} compétence(s) · {c.usage.facts} réalisation(s) ·{" "}
                {c.usage.badges} badge(s)
              </p>
              {editing === c.name && (
                <form
                  className="flex flex-col gap-2 sm:flex-row sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const next = label.trim() === c.name ? null : label.trim() || null;
                    update.mutate({ c, label: next }, { onSuccess: () => setEditing(null) });
                  }}
                >
                  <label className="flex-1">
                    <span className="block text-xs font-medium text-ink mb-1">Libellé affiché (l'identifiant « {c.name} » reste inchangé)</span>
                    <input maxLength={100} value={label} onChange={(e) => setLabel(e.target.value)} className={fieldClasses} data-autofocus />
                  </label>
                  <Button type="submit" size="sm" loading={update.isPending} icon={<Check className="w-3.5 h-3.5" aria-hidden="true" />}>
                    Enregistrer
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(null)} icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}>
                    Annuler
                  </Button>
                </form>
              )}
            </li>
          ))}
        </Card>
      )}

      {pending && (
        <ConfirmDialog
          isOpen
          tone={pending.kind === "reactivate" ? "brand" : "danger"}
          title={
            pending.kind === "delete"
              ? `Supprimer « ${pending.category.displayName} » ?`
              : pending.kind === "archive"
                ? `Archiver « ${pending.category.displayName} » ?`
                : `Réactiver « ${pending.category.displayName} » ?`
          }
          message={
            pending.kind === "delete"
              ? "Catégorie jamais utilisée : elle sera supprimée et ses badges retirés du catalogue actif."
              : pending.kind === "archive"
                ? "Elle ne sera plus proposée pour les nouvelles missions ni les modèles. Les missions, réalisations et badges existants sont conservés."
                : "Elle pourra de nouveau être choisie. Les badges archivés par un administrateur restent archivés."
          }
          confirmLabel={pending.kind === "delete" ? "Supprimer" : pending.kind === "archive" ? "Archiver" : "Réactiver"}
          loading={update.isPending || remove.isPending}
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
