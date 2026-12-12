import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { Compass, MapPin, Plus, X } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import {
  MAX_DOMAINS,
  MAX_SKILLS,
  SKILL_LEVEL_LABELS,
  normalizeSkillLevel,
  type SkillLevel,
  type SkillLevelInput,
} from "../../interfaces/Account";
import {
  useMyDomains,
  useMySkills,
  useReplaceMyDomains,
  useReplaceMySkills,
  useSkillSuggestions,
} from "../../services/hooks/use-account.service";
import { useGetDomain } from "../../services/hooks/use-domain.service";
import { useDiscoveryFilters, useDiscoveryPreferences } from "../../services/hooks/use-personal-space.service";
import { buttonClasses } from "../../components/ui/button.styles";
import { getApiErrorMessage } from "../../services/utils/api-error";

const normalize = (s: string) => s.trim().toLocaleLowerCase("fr");

interface EditorProps {
  initialSkills: SkillLevel[];
  initialDomains: string[];
  catalog: string[];
}

/** « Ce que je souhaite faire ou découvrir » : lecture des catégories préférées, réglées dans les paramètres. */
const WishCard = () => {
  const prefs = useDiscoveryPreferences();
  const filters = useDiscoveryFilters();
  const labels = new Map((filters.data?.categories ?? []).map((c) => [c.name, c.label]));
  const chosen = prefs.data?.preferredCategories ?? [];
  return (
    <Card elevated as="section">
      <SectionHeader
        as="h2"
        className="!mb-4"
        title="Ce que je souhaite faire ou découvrir"
        description="Facultatif. Différent de vos compétences : ces catégories de missions orientent les recommandations."
      />
      {prefs.isLoading ? (
        <p className="text-sm text-ink-muted">Chargement…</p>
      ) : prefs.isError ? (
        <Alert>Impossible de charger vos préférences.</Alert>
      ) : chosen.length === 0 ? (
        <p className="text-sm text-ink-muted">Aucune catégorie choisie pour le moment.</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label="Catégories de mission préférées">
          {chosen.map((name) => (
            <li key={name}>
              <Badge tone="brand">{labels.get(name) ?? name}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 mt-4">
        <Link to="/parametres#accueil" className={buttonClasses({ variant: "secondary", size: "sm" })}>
          <Compass className="w-4 h-4" aria-hidden="true" />
          Choisir mes préférences
        </Link>
        <Link to="/parametres#lieux" className={buttonClasses({ variant: "ghost", size: "sm" })}>
          <MapPin className="w-4 h-4" aria-hidden="true" />
          Mes lieux
        </Link>
      </div>
    </Card>
  );
};

const SkillsEditor = ({ initialSkills, initialDomains, catalog }: EditorProps) => {
  const [skills, setSkills] = useState<SkillLevelInput[]>(() =>
    initialSkills.map((s) => ({ name: s.skill_name, level: normalizeSkillLevel(s.level) })),
  );
  // État dans le catalogue (pending : proposée, en attente de validation) des compétences enregistrées
  const [statuses, setStatuses] = useState(
    () => new Map(initialSkills.map((s) => [normalize(s.skill_name), s.status])),
  );
  const [domains, setDomains] = useState<string[]>(initialDomains);
  const [draftName, setDraftName] = useState("");
  const [draftLevel, setDraftLevel] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState(false);
  const listId = useId();

  // Les suggestions suivent la saisie avec un léger délai
  useEffect(() => {
    const t = setTimeout(() => setQuery(draftName.trim()), 250);
    return () => clearTimeout(t);
  }, [draftName]);
  const { data: suggestions = [] } = useSkillSuggestions(query);

  const replaceSkills = useReplaceMySkills();
  const replaceDomains = useReplaceMyDomains();
  const isSaving = replaceSkills.isPending || replaceDomains.isPending;
  const error = replaceSkills.error ?? replaceDomains.error;

  // Domaines enregistrés mais retirés du catalogue : restent affichés pour pouvoir les décocher
  const domainOptions = [...new Set([...catalog, ...domains])];

  const addSkill = () => {
    const name = draftName.trim();
    if (!name || skills.length >= MAX_SKILLS) return;
    setSaved(false);
    setSkills((current) => {
      const exists = current.some((s) => normalize(s.name) === normalize(name));
      return exists
        ? current.map((s) => (normalize(s.name) === normalize(name) ? { ...s, level: draftLevel } : s))
        : [...current, { name, level: draftLevel }];
    });
    setDraftName("");
  };

  const toggleDomain = (name: string) => {
    setSaved(false);
    setDomains((current) =>
      current.includes(name) ? current.filter((d) => d !== name) : current.length >= MAX_DOMAINS ? current : [...current, name],
    );
  };

  const save = async () => {
    setSaved(false);
    try {
      const savedSkills = await replaceSkills.mutateAsync(skills);
      setStatuses(new Map(savedSkills.map((s) => [normalize(s.skill_name), s.status])));
      await replaceDomains.mutateAsync(domains);
      setSaved(true);
    } catch {
      // Message affiché via replaceSkills.error / replaceDomains.error
    }
  };

  return (
    <div className="w-full max-w-2xl space-y-5">
      <Card elevated as="section">
        <SectionHeader
          as="h2"
          className="!mb-4"
          title="Ce que je sais faire"
          description={`Facultatif. ${skills.length}/${MAX_SKILLS} — le niveau (débutant, intermédiaire, confirmé) est facultatif.`}
        />
        <p className="text-xs text-ink-subtle mb-3">
          Ces niveaux sont purement déclaratifs : ils ne valent ni certification ni diplôme et ne sont vérifiés par personne.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-end mb-4">
          <label className="flex-1 min-w-0">
            <span className="block text-sm font-medium text-ink mb-1">Ajouter une compétence</span>
            <input
              className="input input-bordered w-full bg-surface text-ink"
              value={draftName}
              maxLength={60}
              list={listId}
              placeholder="Ex. premiers secours"
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSkill();
                }
              }}
            />
            <datalist id={listId}>
              {suggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
          <label>
            <span className="block text-sm font-medium text-ink mb-1">Niveau</span>
            <select
              className="select select-bordered w-full bg-surface text-ink"
              value={draftLevel ?? ""}
              onChange={(e) => setDraftLevel(e.target.value === "" ? null : Number(e.target.value))}
            >
              <option value="">Non précisé</option>
              {Object.entries(SKILL_LEVEL_LABELS).map(([level, label]) => (
                <option key={level} value={level}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={addSkill}
            disabled={!draftName.trim() || skills.length >= MAX_SKILLS}
          >
            Ajouter
          </Button>
        </div>

        <p className="text-xs text-ink-subtle mb-3">
          Une compétence absente des suggestions apparaît tout de suite sur votre profil ; elle est proposée à
          l&apos;équipe Bénévolink avant d&apos;être suggérée aux autres bénévoles.
        </p>
        {skills.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucune compétence renseignée. Vous pouvez en ajouter, ce n&apos;est pas obligatoire.</p>
        ) : (
          <ul className="divide-y divide-line">
            {skills.map((skill) => (
              <li key={normalize(skill.name)} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1 min-w-32 text-sm font-medium text-ink break-words">
                  {skill.name}
                  {statuses.get(normalize(skill.name)) === "pending" && (
                    <Badge tone="warning" className="ml-2 align-middle">
                      En attente de validation
                    </Badge>
                  )}
                </span>
                <select
                  aria-label={`Niveau de ${skill.name}`}
                  className="select select-bordered select-sm bg-surface text-ink"
                  value={skill.level ?? ""}
                  onChange={(e) => {
                    setSaved(false);
                    const level = e.target.value === "" ? null : Number(e.target.value);
                    setSkills((current) => current.map((s) => (s.name === skill.name ? { ...s, level } : s)));
                  }}
                >
                  <option value="">Non précisé</option>
                  {Object.entries(SKILL_LEVEL_LABELS).map(([level, label]) => (
                    <option key={level} value={level}>
                      {label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Retirer la compétence ${skill.name}`}
                  className="ds-motion p-1.5 rounded-lg text-ink-subtle hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  onClick={() => {
                    setSaved(false);
                    setSkills((current) => current.filter((s) => s.name !== skill.name));
                  }}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <WishCard />

      <Card elevated as="section">
        <SectionHeader
          as="h2"
          className="!mb-4"
          title="Domaines d'intérêt"
          description={`Facultatif. ${domains.length}/${MAX_DOMAINS} sélectionné${domains.length > 1 ? "s" : ""}.`}
        />
        {domainOptions.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucun domaine n&apos;est proposé pour le moment.</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Domaines d'intérêt">
            {domainOptions.map((name) => {
              const active = domains.includes(name);
              return (
                <li key={name}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={active}
                    onClick={() => toggleDomain(name)}
                    className={`ds-motion text-sm px-3 py-1.5 rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                      active
                        ? "bg-brand-100 text-brand-700 border-brand-200 font-medium"
                        : "bg-surface text-ink-muted border-line-strong hover:text-ink"
                    }`}
                  >
                    {name}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {error && <Alert>{getApiErrorMessage(error, "Impossible d'enregistrer vos compétences et intérêts.")}</Alert>}
      {saved && <Alert tone="success">Compétences et centres d&apos;intérêt enregistrés.</Alert>}

      <div className="flex justify-end">
        <Button onClick={save} loading={isSaving}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
};

/** Onglet « Compétences et intérêts » : listes réelles du profil, enregistrées en une fois. */
const ProfileSkills = () => {
  const skillsQuery = useMySkills();
  const domainsQuery = useMyDomains();
  const catalogQuery = useGetDomain();

  if (skillsQuery.isLoading || domainsQuery.isLoading || catalogQuery.isLoading) {
    return <LoadingState label="Chargement de vos compétences…" />;
  }
  if (skillsQuery.isError || domainsQuery.isError || !skillsQuery.data || !domainsQuery.data) {
    return (
      <div className="w-full max-w-2xl space-y-3">
        <Alert>{getApiErrorMessage(skillsQuery.error ?? domainsQuery.error, "Impossible de charger vos compétences.")}</Alert>
        <Button
          variant="secondary"
          onClick={() => {
            skillsQuery.refetch();
            domainsQuery.refetch();
          }}
        >
          Réessayer
        </Button>
      </div>
    );
  }

  return (
    <SkillsEditor
      initialSkills={skillsQuery.data}
      initialDomains={domainsQuery.data}
      catalog={(catalogQuery.data ?? []).map((d) => d.name)}
    />
  );
};

export default ProfileSkills;
