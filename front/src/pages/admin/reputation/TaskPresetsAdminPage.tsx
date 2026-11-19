import { useId, useState, type FormEvent } from "react";
import { Archive, ClipboardList, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Badge from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import ConfirmDialog from "../../../components/ui/ConfirmDialog";
import UiEmptyState from "../../../components/ui/EmptyState";
import FilterChips from "../../../components/ui/FilterChips";
import LoadingState from "../../../components/ui/LoadingState";
import Modal from "../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../components/ui/ModalSections";
import SearchField from "../../../components/ui/SearchField";
import SectionHeader from "../../../components/ui/SectionHeader";
import { fieldClasses } from "../../../components/tasks/TaskEditors";
import { AdminReputationApi, type PresetPayload } from "../../../services/api/AdminReputation.api";
import type { ITaskPreset } from "../../../services/api/TaskPreset.api";
import { useAdminSkills } from "../../../services/hooks/use-account.service";
import { useAdminMutation, useAdminPresets } from "../../../services/hooks/use-admin-reputation.service";
import { useCategoryLabel, useMissionCategories } from "../../../services/hooks/use-mission-category.service";
import { getApiErrorMessage } from "../../../services/utils/api-error";

const TYPE_LABELS = { before: "Avant l'événement", during: "Pendant l'événement", after: "Après l'événement" } as const;
type Filter = "active" | "archived" | "all";
type Pending = { kind: "archive" | "reactivate" | "delete"; preset: ITaskPreset } | null;

/**
 * Modèles de tâches proposés aux organisateurs. Une mission COPIE les champs du modèle à sa
 * création : modifier ou supprimer un modèle ne change aucune mission existante.
 */
export default function TaskPresetsAdminPage() {
  const { data = [], isPending, isError, error } = useAdminPresets();
  const categoryLabel = useCategoryLabel();
  const [filter, setFilter] = useState<Filter>("active");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<ITaskPreset | "new" | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const status = useAdminMutation((v: { p: ITaskPreset; archived: boolean }) =>
    AdminReputationApi.updatePreset(v.p.id, { archived: v.archived, version: v.p.version }),
  );
  const remove = useAdminMutation((p: ITaskPreset) => AdminReputationApi.deletePreset(p.id));
  const needle = q.trim().toLowerCase();
  const shown = data
    .filter((p) => (filter === "all" ? true : filter === "archived" ? !!p.archived_at : !p.archived_at))
    .filter((p) => !needle || p.name.toLowerCase().includes(needle));

  const confirm = () => {
    if (!pending) return;
    const done = { onSuccess: () => setPending(null) };
    if (pending.kind === "delete") remove.mutate(pending.preset, done);
    else status.mutate({ p: pending.preset, archived: pending.kind === "archive" }, done);
  };

  return (
    <div className="max-w-4xl">
      <SectionHeader
        title="Modèles de tâches"
        description="Modèles proposés aux organisateurs à la création d'une mission. Leurs modifications ne s'appliquent qu'aux nouvelles missions."
        actions={
          <Button icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setEditing("new")}>
            Nouveau modèle
          </Button>
        }
      />
      <div className="flex flex-col gap-3 mb-4 sm:flex-row sm:items-center sm:justify-between">
        <FilterChips
          label="Filtrer les modèles"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "active", label: "Actifs" },
            { value: "archived", label: "Archivés" },
            { value: "all", label: "Tous" },
          ]}
        />
        <SearchField label="Rechercher un modèle" value={q} onChange={setQ} placeholder="Nom du modèle" className="sm:w-64" />
      </div>
      {(status.error ?? remove.error) && <Alert className="mb-4">{getApiErrorMessage(status.error ?? remove.error)}</Alert>}

      {isPending ? (
        <LoadingState label="Chargement des modèles…" />
      ) : isError ? (
        <Alert>{getApiErrorMessage(error, "Impossible de charger les modèles.")}</Alert>
      ) : shown.length === 0 ? (
        <UiEmptyState icon={<ClipboardList className="w-8 h-8" />} title="Aucun modèle" description="Changez de filtre ou créez un modèle." />
      ) : (
        <Card as="ul" flush elevated className="divide-y divide-line">
          {shown.map((p) => (
            <li key={p.id} className="px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink break-words">
                  {p.name}
                  {p.archived_at && <Badge>Archivé</Badge>}
                  {p.category && <Badge tone="brand">{categoryLabel(p.category)}</Badge>}
                </p>
                {p.description && <p className="text-sm text-ink-muted whitespace-pre-line break-words line-clamp-3">{p.description}</p>}
                <p className="text-xs text-ink-subtle break-words">
                  {TYPE_LABELS[p.type]} · {p.number_of_volunteer} bénévole(s)
                  {p.skills.length > 0 && ` · ${p.skills.join(", ")}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-1 shrink-0">
                <Button size="sm" variant="secondary" icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => setEditing(p)}>
                  Modifier
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={p.archived_at ? <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> : <Archive className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() => setPending({ kind: p.archived_at ? "reactivate" : "archive", preset: p })}
                >
                  {p.archived_at ? "Réactiver" : "Archiver"}
                </Button>
                <Button size="sm" variant="danger-soft" icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => setPending({ kind: "delete", preset: p })}>
                  Supprimer
                </Button>
              </div>
            </li>
          ))}
        </Card>
      )}

      {editing && <PresetModal preset={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {pending && (
        <ConfirmDialog
          isOpen
          tone={pending.kind === "reactivate" ? "brand" : "danger"}
          title={`${pending.kind === "delete" ? "Supprimer" : pending.kind === "archive" ? "Archiver" : "Réactiver"} « ${pending.preset.name} » ?`}
          message={
            pending.kind === "delete"
              ? "Le modèle sera définitivement supprimé. Les missions déjà créées à partir de lui ne changent pas."
              : pending.kind === "archive"
                ? "Il ne sera plus proposé aux organisateurs. Les missions existantes ne changent pas."
                : "Il sera de nouveau proposé aux organisateurs."
          }
          confirmLabel={pending.kind === "delete" ? "Supprimer" : pending.kind === "archive" ? "Archiver" : "Réactiver"}
          loading={status.isPending || remove.isPending}
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

function PresetModal({ preset, onClose }: { preset: ITaskPreset | null; onClose: () => void }) {
  const titleId = useId();
  const ids = { name: useId(), description: useId(), type: useId(), count: useId(), category: useId(), skills: useId(), list: useId() };
  const { data: categories = [] } = useMissionCategories();
  const { data: skillsCatalog = [] } = useAdminSkills("approved");
  const [name, setName] = useState(preset?.name ?? "");
  const [description, setDescription] = useState(preset?.description ?? "");
  const [type, setType] = useState<PresetPayload["type"]>(preset?.type ?? "during");
  const [count, setCount] = useState(String(preset?.number_of_volunteer ?? 1));
  const [category, setCategory] = useState(preset?.category ?? "");
  const [skills, setSkills] = useState((preset?.skills ?? []).join(", "));
  // Catégories proposées : non archivées, plus la catégorie actuelle du modèle (lisible)
  const choices = categories.filter((c) => !c.archived_at || c.name === preset?.category);
  const save = useAdminMutation((payload: PresetPayload) =>
    preset
      ? AdminReputationApi.updatePreset(preset.id, { ...payload, category: payload.category ?? null, version: preset.version })
      : AdminReputationApi.createPreset(payload),
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        name: name.trim(),
        description: description.trim(),
        type,
        status: "in_progress",
        number_of_volunteer: Number(count),
        category: category || undefined,
        skills: skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      },
      { onSuccess: onClose },
    );
  };
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush dismissible={!save.isPending}>
      <form onSubmit={submit} className="flex flex-col max-h-[90vh]">
        <ModalHeader titleId={titleId} title={preset ? "Modifier le modèle" : "Nouveau modèle de tâche"} onClose={onClose} />
        <ModalBody className="space-y-3">
          {preset && <Alert tone="info">Les missions déjà créées depuis ce modèle ne seront pas modifiées.</Alert>}
          <label htmlFor={ids.name} className="block text-sm font-medium text-ink">
            Nom
            <input id={ids.name} required maxLength={75} value={name} onChange={(e) => setName(e.target.value)} className={`${fieldClasses} mt-1`} />
          </label>
          <label htmlFor={ids.description} className="block text-sm font-medium text-ink">
            Description proposée
            <textarea id={ids.description} rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} className={`${fieldClasses} mt-1`} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label htmlFor={ids.type} className="block text-sm font-medium text-ink">
              Moment
              <select id={ids.type} value={type} onChange={(e) => setType(e.target.value as PresetPayload["type"])} className={`${fieldClasses} mt-1`}>
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={ids.count} className="block text-sm font-medium text-ink">
              Bénévoles
              <input id={ids.count} type="number" min={1} max={10000} required value={count} onChange={(e) => setCount(e.target.value)} className={`${fieldClasses} mt-1`} />
            </label>
            <label htmlFor={ids.category} className="block text-sm font-medium text-ink">
              Catégorie de mission
              <select id={ids.category} value={category} onChange={(e) => setCategory(e.target.value)} className={`${fieldClasses} mt-1`}>
                <option value="">Aucune</option>
                {choices.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.displayName ?? c.name}
                    {c.archived_at ? " (archivée)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label htmlFor={ids.skills} className="block text-sm font-medium text-ink">
            Compétences recherchées <span className="font-normal text-ink-subtle">(publiées au catalogue, séparées par des virgules)</span>
            <input id={ids.skills} list={ids.list} value={skills} onChange={(e) => setSkills(e.target.value)} className={`${fieldClasses} mt-1`} />
            <datalist id={ids.list}>
              {skillsCatalog.map((s) => (
                <option key={s.name} value={s.name} />
              ))}
            </datalist>
          </label>
          {save.isError && <Alert>{getApiErrorMessage(save.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!name.trim() || Number(count) < 1} fullWidth>
            Enregistrer
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
