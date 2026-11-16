import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import Button from "../ui/Button";
import Alert from "../ui/Alert";
import { TASK_PHASE_META, TASK_PHASES } from "../../config/taskDisplay";
import type { SlotInput, Task, TaskInput, TaskPhase, TaskSlot } from "../../interfaces/Task";
import type { ITaskPreset } from "../../services/api/TaskPreset.api";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { isoToSlotFields, slotFieldsToIso } from "../../utils/event-time";

export const fieldClasses =
  "w-full bg-surface border border-line-strong rounded-xl p-2.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition disabled:bg-gray-50 disabled:text-ink-muted";

interface SlotFields {
  key: number;
  date: string;
  startTime: string;
  endTime: string;
  capacity: string;
}

let slotKey = 0;
const emptySlot = (date: string): SlotFields => ({
  key: ++slotKey,
  date,
  startTime: "09:00",
  endTime: "12:00",
  capacity: "1",
});

/** Champs jour / début / fin / capacité d'un créneau ; signale un passage de minuit. */
const SlotFieldsRow = ({
  value,
  onChange,
  onRemove,
  timesLocked = false,
  minCapacity = 1,
}: {
  value: SlotFields;
  onChange: (v: SlotFields) => void;
  onRemove?: () => void;
  timesLocked?: boolean;
  minCapacity?: number;
}) => {
  const id = useId();
  const overnight = value.endTime && value.startTime && value.endTime <= value.startTime;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr_0.8fr_auto] gap-2 items-end">
      <label className="col-span-2 sm:col-span-1 text-xs text-ink-muted" htmlFor={`${id}-d`}>
        Jour
        <input
          id={`${id}-d`}
          type="date"
          className={fieldClasses}
          value={value.date}
          disabled={timesLocked}
          onChange={(e) => onChange({ ...value, date: e.target.value })}
        />
      </label>
      <label className="text-xs text-ink-muted" htmlFor={`${id}-s`}>
        Début
        <input
          id={`${id}-s`}
          type="time"
          className={fieldClasses}
          value={value.startTime}
          disabled={timesLocked}
          onChange={(e) => onChange({ ...value, startTime: e.target.value })}
        />
      </label>
      <label className="text-xs text-ink-muted" htmlFor={`${id}-e`}>
        Fin {overnight && <span className="text-amber-700">(lendemain)</span>}
        <input
          id={`${id}-e`}
          type="time"
          className={fieldClasses}
          value={value.endTime}
          disabled={timesLocked}
          onChange={(e) => onChange({ ...value, endTime: e.target.value })}
        />
      </label>
      <label className="text-xs text-ink-muted" htmlFor={`${id}-c`}>
        Places
        <input
          id={`${id}-c`}
          type="number"
          min={minCapacity}
          max={10000}
          className={fieldClasses}
          value={value.capacity}
          onChange={(e) => onChange({ ...value, capacity: e.target.value })}
        />
      </label>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="h-10 px-2 text-red-700 hover:text-red-800 justify-self-end"
          aria-label="Retirer ce créneau"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      ) : (
        <span className="hidden sm:block" />
      )}
    </div>
  );
};

/** Validation locale d'un créneau ; le serveur reste l'autorité (phase, futur, 24 h…). */
function toSlotInput(fields: SlotFields, timezone: string): SlotInput | string {
  if (!fields.date || !fields.startTime || !fields.endTime) return "Renseignez le jour et les heures de chaque créneau.";
  const capacity = Number(fields.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) return "La capacité doit être d'au moins un bénévole.";
  const { start, end } = slotFieldsToIso(fields.date, fields.startTime, fields.endTime, timezone);
  return { start, end, capacity };
}

// ─────────────────────────────── Tâche ───────────────────────────────

export const TaskEditorModal = ({
  isOpen,
  task,
  timezone,
  defaultDate,
  presets,
  categories,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  /** Absente : création (avec ses créneaux initiaux) */
  task?: Task;
  timezone: string;
  defaultDate: string;
  presets: ITaskPreset[];
  categories: string[];
  onClose: () => void;
  onSave: (input: TaskInput, slots: SlotInput[]) => Promise<unknown>;
}) => {
  const titleId = useId();
  const isEdit = !!task;
  const [name, setName] = useState(task?.name ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [type, setType] = useState<TaskPhase>(task?.type ?? "during");
  const [skills, setSkills] = useState<string[]>(task?.skill_category ?? []);
  const [slots, setSlots] = useState<SlotFields[]>(() => [emptySlot(defaultDate)]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const applyPreset = (id: string) => {
    const preset = presets.find((p) => String(p.id) === id);
    if (!preset) return;
    setName(preset.name);
    setType(preset.type);
    setSkills(preset.taskpreset_skill_category.map((c) => c.skill_CATEGORY).filter((c) => categories.includes(c)));
    setSlots((list) => list.map((s, i) => (i === 0 ? { ...s, capacity: String(preset.number_of_volunteer || 1) } : s)));
  };

  const submit = async () => {
    setError("");
    if (!name.trim() || !description.trim()) return setError("Le nom et la description sont obligatoires.");
    const inputs: SlotInput[] = [];
    if (!isEdit) {
      for (const s of slots) {
        const r = toSlotInput(s, timezone);
        if (typeof r === "string") return setError(r);
        inputs.push(r);
      }
    }
    setSaving(true);
    try {
      await onSave({ name: name.trim(), description: description.trim(), type, skill_category: skills }, inputs);
      onClose();
    } catch (e) {
      setError(getApiErrorMessage(e, "L'enregistrement de la tâche a échoué."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !saving && onClose()} labelledBy={titleId} size="xl" flush dismissible={!saving}>
      <ModalHeader
        titleId={titleId}
        title={isEdit ? "Modifier la tâche" : "Nouvelle tâche"}
        subtitle={`Horaires en heure locale (${timezone})`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-4">
        {!isEdit && presets.length > 0 && (
          <label className="text-sm font-medium text-ink">
            Partir d'un modèle
            <select className={`${fieldClasses} mt-1`} defaultValue="" onChange={(e) => applyPreset(e.target.value)}>
              <option value="">Aucun modèle</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm font-medium text-ink">
          Nom <span className="text-red-600" aria-hidden="true">*</span>
          <input className={`${fieldClasses} mt-1`} maxLength={75} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-sm font-medium text-ink">
          Description <span className="text-red-600" aria-hidden="true">*</span>
          <textarea
            className={`${fieldClasses} mt-1 min-h-24 resize-y`}
            placeholder="Missions, lieu de rendez-vous, tenue, consignes…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-ink mb-2">Phase</legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {TASK_PHASES.map((phase) => (
              <label
                key={phase}
                className={`ds-motion flex flex-col gap-0.5 rounded-xl border p-3 cursor-pointer text-sm ${
                  type === phase ? "border-brand-500 bg-brand-50" : "border-line-strong bg-surface"
                }`}
              >
                <span className="flex items-center gap-2 font-medium text-ink">
                  <input type="radio" name={`${titleId}-phase`} checked={type === phase} onChange={() => setType(phase)} />
                  {TASK_PHASE_META[phase].label}
                </span>
                <span className="text-xs text-ink-subtle">{TASK_PHASE_META[phase].long}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium text-ink mb-2">Compétences recherchées (facultatif)</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => {
              const active = skills.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSkills((list) => (active ? list.filter((x) => x !== c) : [...list, c]))}
                  className={`ds-motion text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                    active ? "bg-brand-100 text-brand-700 border-brand-200" : "bg-surface text-ink-muted border-line-strong hover:text-ink"
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </fieldset>

        {!isEdit && (
          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium text-ink mb-1">Créneaux</legend>
            {slots.map((s, index) => (
              <SlotFieldsRow
                key={s.key}
                value={s}
                onChange={(v) => setSlots((list) => list.map((x, i) => (i === index ? v : x)))}
                onRemove={slots.length > 1 ? () => setSlots((list) => list.filter((_, i) => i !== index)) : undefined}
              />
            ))}
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => setSlots((list) => [...list, emptySlot(list[list.length - 1]?.date ?? defaultDate)])}
            >
              Ajouter un créneau
            </Button>
            <p className="text-xs text-ink-subtle">
              Une heure de fin antérieure au début désigne le lendemain (créneau de nuit). 24 h maximum par créneau.
            </p>
          </fieldset>
        )}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={saving}>
          Annuler
        </Button>
        <Button fullWidth loading={saving} onClick={submit}>
          {isEdit ? "Enregistrer" : "Créer la tâche"}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

// ─────────────────────────────── Créneau ───────────────────────────────

export const SlotEditorModal = ({
  isOpen,
  slot,
  timezone,
  defaultDate,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  /** Absent : ajout d'un créneau */
  slot?: TaskSlot;
  timezone: string;
  defaultDate: string;
  onClose: () => void;
  onSave: (input: Partial<SlotInput>) => Promise<unknown>;
}) => {
  const titleId = useId();
  const [fields, setFields] = useState<SlotFields>(() =>
    slot
      ? { key: ++slotKey, ...isoToSlotFields(slot.start, slot.end, timezone), capacity: String(slot.capacity) }
      : emptySlot(defaultDate),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const timesLocked = (slot?.assigned ?? 0) > 0;

  const submit = async () => {
    setError("");
    const input = toSlotInput(fields, timezone);
    if (typeof input === "string") return setError(input);
    if (slot && input.capacity < slot.assigned)
      return setError(`La capacité ne peut pas être inférieure aux ${slot.assigned} bénévoles déjà affectés.`);
    setSaving(true);
    try {
      // Horaires figés avec inscrits : seule la capacité est envoyée
      await onSave(timesLocked ? { capacity: input.capacity } : input);
      onClose();
    } catch (e) {
      setError(getApiErrorMessage(e, "L'enregistrement du créneau a échoué."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !saving && onClose()} labelledBy={titleId} size="lg" flush dismissible={!saving}>
      <ModalHeader
        titleId={titleId}
        title={slot ? "Modifier le créneau" : "Nouveau créneau"}
        subtitle={`Heure locale (${timezone})`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-4">
        {timesLocked && (
          <Alert tone="warning">
            {slot!.assigned} bénévole{slot!.assigned > 1 ? "s sont inscrits" : " est inscrit"} : les horaires sont figés
            (une reconfirmation sera nécessaire) et la capacité ne peut pas descendre sous ce nombre.
          </Alert>
        )}
        <SlotFieldsRow value={fields} onChange={setFields} timesLocked={timesLocked} minCapacity={Math.max(slot?.assigned ?? 1, 1)} />
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={saving}>
          Annuler
        </Button>
        <Button fullWidth loading={saving} onClick={submit}>
          Enregistrer
        </Button>
      </ModalFooter>
    </Modal>
  );
};
