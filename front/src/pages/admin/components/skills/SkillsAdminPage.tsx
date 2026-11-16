import { useId, useState } from "react";
import { Check, GitMerge, Plus, Sparkles, X } from "lucide-react";
import SectionHeader from "../../../../components/ui/SectionHeader";
import Card from "../../../../components/ui/Card";
import Button from "../../../../components/ui/Button";
import Badge, { type BadgeTone } from "../../../../components/ui/Badge";
import Alert from "../../../../components/ui/Alert";
import FilterChips from "../../../../components/ui/FilterChips";
import LoadingState from "../../../../components/ui/LoadingState";
import UiEmptyState from "../../../../components/ui/EmptyState";
import type { AdminSkill, SkillStatus } from "../../../../interfaces/Account";
import {
  useAdminCreateSkill,
  useAdminMergeSkill,
  useAdminSetSkillStatus,
  useAdminSkills,
} from "../../../../services/hooks/use-account.service";
import { getApiErrorMessage } from "../../../../services/utils/api-error";

const inputClasses =
  "w-full h-10 bg-surface border border-line-strong rounded-xl px-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition";

const STATUS: Record<SkillStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "À valider", tone: "warning" },
  approved: { label: "Publiée", tone: "brand" },
  rejected: { label: "Refusée", tone: "neutral" },
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");

/**
 * Catalogue des compétences : les saisies des utilisateurs arrivent « À valider » (visibles sur
 * leur profil, jamais suggérées). L'admin publie, refuse, ou fusionne une variante dans une
 * compétence existante (les profils sont rattachés à la compétence cible).
 */
const SkillsAdminPage = () => {
  const [filter, setFilter] = useState<SkillStatus>("pending");
  const { data: skills = [], isLoading, isError } = useAdminSkills(filter);
  const { data: approved = [] } = useAdminSkills("approved");
  const setStatus = useAdminSetSkillStatus();
  const merge = useAdminMergeSkill();
  const create = useAdminCreateSkill();
  const [newName, setNewName] = useState("");
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState("");
  const newId = useId();
  const listId = useId();

  const error = setStatus.error ?? merge.error ?? create.error;

  const confirmMerge = (source: AdminSkill) => {
    const target = approved.find((s) => s.name.toLowerCase() === mergeTarget.trim().toLowerCase());
    if (!target) return;
    merge.mutate({ name: source.name, into: target.name }, { onSuccess: () => setMergeSource(null) });
  };

  return (
    <div className="max-w-3xl">
      <SectionHeader
        title="Compétences"
        description="Validez les compétences proposées par les bénévoles avant qu'elles ne soient suggérées à tous."
      />

      <Card elevated className="mb-5">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(newName, { onSuccess: () => setNewName("") });
          }}
        >
          <div className="flex-1">
            <label htmlFor={newId} className="block text-sm font-medium text-ink mb-1.5">
              Ajouter une compétence publiée
            </label>
            <input
              id={newId}
              type="text"
              maxLength={100}
              placeholder="Ex. Premiers secours"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={inputClasses}
            />
          </div>
          <Button type="submit" disabled={!newName.trim()} loading={create.isPending} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
            Ajouter
          </Button>
        </form>
      </Card>

      <div className="mb-4">
        <FilterChips
          label="Filtrer par état"
          value={filter}
          onChange={setFilter}
          options={(Object.keys(STATUS) as SkillStatus[]).map((s) => ({ value: s, label: STATUS[s].label }))}
        />
      </div>

      {error && <Alert className="mb-4">{getApiErrorMessage(error, "L'opération a échoué.")}</Alert>}

      <datalist id={listId}>
        {approved.map((s) => (
          <option key={s.name} value={s.name} />
        ))}
      </datalist>

      {isLoading ? (
        <LoadingState label="Chargement des compétences…" />
      ) : isError ? (
        <Alert>Impossible de charger les compétences.</Alert>
      ) : skills.length === 0 ? (
        <UiEmptyState
          icon={<Sparkles className="w-8 h-8" />}
          title={filter === "pending" ? "Aucune compétence à valider" : "Aucune compétence"}
          description={filter === "pending" ? "Les nouvelles propositions des bénévoles apparaîtront ici." : "Changez de filtre."}
        />
      ) : (
        <Card as="ul" flush elevated className="divide-y divide-line">
          {skills.map((skill) => (
            <li key={skill.name} className="px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink break-all">{skill.name}</span>
                <Badge tone={STATUS[skill.status].tone}>{STATUS[skill.status].label}</Badge>
                <span className="text-xs text-ink-subtle">
                  {skill.usage} profil{skill.usage > 1 ? "s" : ""} · ajoutée le {formatDate(skill.created_at)}
                </span>
                <div className="flex flex-wrap gap-1 sm:ml-auto">
                  {skill.status !== "approved" && (
                    <Button
                      size="sm"
                      icon={<Check className="w-3.5 h-3.5" aria-hidden="true" />}
                      loading={setStatus.isPending && setStatus.variables?.name === skill.name}
                      onClick={() => setStatus.mutate({ name: skill.name, status: "approved" })}
                    >
                      Publier
                    </Button>
                  )}
                  {skill.status !== "rejected" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => setStatus.mutate({ name: skill.name, status: "rejected" })}
                    >
                      Refuser
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<GitMerge className="w-3.5 h-3.5" aria-hidden="true" />}
                    aria-expanded={mergeSource === skill.name}
                    onClick={() => {
                      setMergeTarget("");
                      setMergeSource(mergeSource === skill.name ? null : skill.name);
                    }}
                  >
                    Fusionner
                  </Button>
                </div>
              </div>
              {mergeSource === skill.name && (
                <form
                  className="flex flex-col gap-2 sm:flex-row sm:items-end"
                  onSubmit={(event) => {
                    event.preventDefault();
                    confirmMerge(skill);
                  }}
                >
                  <label className="flex-1">
                    <span className="block text-xs font-medium text-ink mb-1">
                      Compétence publiée qui remplace « {skill.name} »
                    </span>
                    <input
                      list={listId}
                      value={mergeTarget}
                      onChange={(e) => setMergeTarget(e.target.value)}
                      className={inputClasses}
                    />
                  </label>
                  <Button
                    type="submit"
                    size="sm"
                    loading={merge.isPending}
                    disabled={
                      !approved.some(
                        (s) => s.name !== skill.name && s.name.toLowerCase() === mergeTarget.trim().toLowerCase(),
                      )
                    }
                  >
                    Confirmer la fusion
                  </Button>
                </form>
              )}
            </li>
          ))}
        </Card>
      )}
    </div>
  );
};

export default SkillsAdminPage;
