import { useId, useState, type FormEvent } from "react";
import { Archive, Award, CopyPlus, Pencil, Plus, RotateCcw } from "lucide-react";
import BadgeMedal, { TierBadge } from "../../../components/engagement/BadgeMedal";
import Alert from "../../../components/ui/Alert";
import Badge from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import ConfirmDialog from "../../../components/ui/ConfirmDialog";
import UiEmptyState from "../../../components/ui/EmptyState";
import LoadingState from "../../../components/ui/LoadingState";
import Modal from "../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../components/ui/ModalSections";
import SearchField from "../../../components/ui/SearchField";
import SectionHeader from "../../../components/ui/SectionHeader";
import { fieldClasses } from "../../../components/tasks/TaskEditors";
import PaginationButtons from "../components/shared/Paginationbuttons";
import type { BadgeFamily, BadgeTier } from "../../../interfaces/Engagement";
import { AdminReputationApi, type AdminBadge, type BadgePayload, type ReputationSettings } from "../../../services/api/AdminReputation.api";
import { useAdminBadges, useAdminMutation, useReputationSettings } from "../../../services/hooks/use-admin-reputation.service";
import { useGetDomain } from "../../../services/hooks/use-domain.service";
import { useMissionCategories } from "../../../services/hooks/use-mission-category.service";
import { getApiErrorMessage } from "../../../services/utils/api-error";
import { signed } from "../../../utils/engagement";
import { badgeConditionText, criterionLabel, FAMILY_LABELS } from "../../../utils/admin-reputation";

const KARMA_LABELS: Record<string, string> = {
  initial: "Capital de départ",
  min: "Plancher",
  max: "Plafond",
  participation: "Bénévole : participation validée",
  lateReplacement: "Bénévole : remplacement de dernière minute",
  lateWithdrawal: "Bénévole : désistement tardif retenu",
  noShow: "Bénévole : absence non justifiée",
  eventCompleted: "Association : événement réalisé",
};
const selectClasses = `${fieldClasses} h-10 py-0`;

type Dialog =
  | { kind: "create"; from?: AdminBadge }
  | { kind: "edit"; badge: AdminBadge }
  | { kind: "status"; badge: AdminBadge }
  | null;

/**
 * Catalogue des badges (administration) : recherche, filtres, pagination serveur. Les conditions
 * d'un badge sont figées : les changer crée une nouvelle définition et archive l'ancienne. Aucune
 * attribution manuelle : l'obtention reste calculée sur les faits validés.
 */
export default function BadgesAdminPage() {
  const [q, setQ] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [family, setFamily] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog>(null);
  const settings = useReputationSettings();
  const list = useAdminBadges({ q: q.trim() || undefined, beneficiary: beneficiary || undefined, family: family || undefined, status: status || undefined, page });
  const statusChange = useAdminMutation((b: AdminBadge) =>
    AdminReputationApi.setBadgeStatus(b.id, b.status === "active" ? "archive" : "reactivate", b.version),
  );
  const filter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="max-w-5xl">
      <SectionHeader
        title="Badges"
        description="Catalogue des récompenses. L'obtention est toujours calculée à partir des participations validées : aucune attribution manuelle."
        actions={
          <Button icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setDialog({ kind: "create" })} disabled={!settings.data}>
            Créer un badge
          </Button>
        }
      />

      <Card className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchField label="Rechercher un badge" value={q} onChange={filter(setQ)} placeholder="Nom, code, catégorie…" />
        <select aria-label="Bénéficiaire" value={beneficiary} onChange={(e) => filter(setBeneficiary)(e.target.value)} className={selectClasses}>
          <option value="">Tous les bénéficiaires</option>
          <option value="volunteer">Bénévoles</option>
          <option value="organization">Associations</option>
        </select>
        <select aria-label="Famille" value={family} onChange={(e) => filter(setFamily)(e.target.value)} className={selectClasses}>
          <option value="">Toutes les familles</option>
          {Object.entries(FAMILY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="État" value={status} onChange={(e) => filter(setStatus)(e.target.value)} className={selectClasses}>
          <option value="">Actifs et archivés</option>
          <option value="active">Actifs</option>
          <option value="archived">Archivés</option>
        </select>
      </Card>

      {list.isPending ? (
        <LoadingState label="Chargement des badges…" />
      ) : list.isError ? (
        <Alert>{getApiErrorMessage(list.error, "Impossible de charger les badges.")}</Alert>
      ) : list.data.items.length === 0 ? (
        <UiEmptyState icon={<Award className="w-8 h-8" />} title="Aucun badge" description="Aucun badge ne correspond à ces critères." />
      ) : (
        <>
          <p className="text-xs text-ink-subtle mb-2">{list.data.total.toLocaleString("fr-FR")} badge(s)</p>
          <Card as="ul" flush elevated className="divide-y divide-line">
            {list.data.items.map((b) => (
              <li key={b.id} className="px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-start">
                <BadgeMedal badge={b} locked={b.status === "archived"} size="sm" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink break-words">
                    {b.displayName}
                    {b.tier && <TierBadge tier={b.tier} />}
                    <Badge tone={b.status === "active" ? "brand" : "neutral"}>{b.status === "active" ? "Actif" : "Archivé"}</Badge>
                    {b.pendingReconciliation && <Badge tone="info">Rattrapage en cours</Badge>}
                  </p>
                  <p className="text-sm text-ink-muted break-words">{b.description}</p>
                  <p className="text-xs text-ink-subtle break-words">
                    {badgeConditionText(b)} · {b.awards.toLocaleString("fr-FR")} attribution(s) · code {b.code}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1 shrink-0">
                  <Button size="sm" variant="secondary" icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => setDialog({ kind: "edit", badge: b })}>
                    Textes
                  </Button>
                  {b.status === "active" && (
                    <Button size="sm" variant="secondary" icon={<CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => setDialog({ kind: "create", from: b })}>
                      Nouvelle version
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={b.status === "active" ? "danger-soft" : "secondary"}
                    icon={b.status === "active" ? <Archive className="w-3.5 h-3.5" aria-hidden="true" /> : <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setDialog({ kind: "status", badge: b })}
                  >
                    {b.status === "active" ? "Archiver" : "Réactiver"}
                  </Button>
                </div>
              </li>
            ))}
          </Card>
          <PaginationButtons page={page} totalPages={list.data.pageCount} onPageChange={setPage} />
        </>
      )}

      {settings.data && <KarmaScaleCard settings={settings.data} />}

      {dialog?.kind === "create" && settings.data && (
        <BadgeFormModal settings={settings.data} from={dialog.from} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "edit" && settings.data && (
        <BadgeTextModal badge={dialog.badge} icons={settings.data.icons} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "status" && (
        <ConfirmDialog
          isOpen
          tone={dialog.badge.status === "active" ? "danger" : "brand"}
          title={dialog.badge.status === "active" ? "Archiver ce badge ?" : "Réactiver ce badge ?"}
          message={
            dialog.badge.status === "active"
              ? `Il ne sera plus attribué. Les ${dialog.badge.awards} attribution(s) existantes restent acquises ; une correction de présence peut encore en retirer.`
              : "Il sera de nouveau attribué. Les bénévoles ou associations qui remplissent déjà ses conditions le recevront sans notification de masse."
          }
          confirmLabel={dialog.badge.status === "active" ? "Archiver" : "Réactiver"}
          loading={statusChange.isPending}
          onConfirm={() => statusChange.mutate(dialog.badge, { onSuccess: () => setDialog(null) })}
          onCancel={() => setDialog(null)}
        />
      )}
      {statusChange.isError && <Alert className="mt-3">{getApiErrorMessage(statusChange.error)}</Alert>}
    </div>
  );
}

/** Barèmes du karma en lecture seule (aucun éditeur en V1). */
function KarmaScaleCard({ settings }: { settings: ReputationSettings }) {
  const entries = Object.entries(settings.karma).filter(([k]) => k in KARMA_LABELS);
  return (
    <Card as="section" aria-label="Barèmes du karma" className="mt-8">
      <h2 className="font-semibold text-ink mb-1">Barèmes du karma (lecture seule)</h2>
      <p className="text-xs text-ink-subtle mb-3">
        Version {settings.karma.version}. Aucune modification ni attribution manuelle de karma depuis l'administration.
      </p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 text-sm">
        {entries.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-ink-muted">{KARMA_LABELS[k]}</dt>
            <dd className="font-medium text-ink tabular-nums">{["initial", "min", "max"].includes(k) ? v : signed(v)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const Field = ({ label, id, children }: { label: string; id: string; children: React.ReactNode }) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium text-ink mb-1">
      {label}
    </label>
    {children}
  </div>
);

/** Création (ou nouvelle version) : conditions choisies dans les ensembles fermés de l'API. */
function BadgeFormModal({ settings, from, onClose }: { settings: ReputationSettings; from?: AdminBadge; onClose: () => void }) {
  const titleId = useId();
  const ids = { family: useId(), criterion: useId(), ref: useId(), threshold: useId(), tier: useId(), name: useId(), description: useId(), icon: useId() };
  const { data: categories = [] } = useMissionCategories();
  const { data: domains = [] } = useGetDomain();
  const [family, setFamily] = useState<BadgeFamily>(from?.family ?? "volunteer_general");
  const rule = settings.families[family];
  const [criterion, setCriterion] = useState(from?.criterion ?? rule.criteria[0]);
  const [refKey, setRefKey] = useState(from?.refKey ?? "");
  const [threshold, setThreshold] = useState(String(from ? from.threshold + 1 : 1));
  const [tier, setTier] = useState<BadgeTier | "">(from?.tier ?? "");
  const [name, setName] = useState(from?.name ?? "");
  const [description, setDescription] = useState(from?.description ?? "");
  const [icon, setIcon] = useState(from?.icon ?? "award");
  const save = useAdminMutation((p: BadgePayload) => AdminReputationApi.createBadge(p));
  const refs =
    rule.ref === "category"
      ? categories.filter((c) => !c.archived_at).map((c) => ({ value: c.name, label: c.displayName ?? c.name }))
      : rule.ref === "domain"
        ? domains.map((d: { name: string }) => ({ value: d.name, label: d.name }))
        : [];

  const changeFamily = (f: BadgeFamily) => {
    setFamily(f);
    setCriterion(settings.families[f].criteria[0]);
    setRefKey("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        family,
        criterion,
        refKey: rule.ref ? refKey : undefined,
        threshold: Number(threshold),
        tier: tier || undefined,
        name: name.trim(),
        description: description.trim(),
        icon,
        ...(from ? { replacesId: from.id, replacesVersion: from.version } : {}),
      },
      { onSuccess: onClose },
    );
  };
  const ready = name.trim() && description.trim() && Number(threshold) >= 1 && (!rule.ref || refKey);

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush dismissible={!save.isPending}>
      <form onSubmit={submit} className="flex flex-col max-h-[90vh]">
        <ModalHeader
          titleId={titleId}
          title={from ? "Nouvelle version du badge" : "Créer un badge"}
          subtitle={from ? `Remplace « ${from.displayName} », qui sera archivé (acquis conservés)` : undefined}
          onClose={onClose}
        />
        <ModalBody className="space-y-3">
          <Alert tone="info">
            Les conditions sont figées après la création. Les bénévoles ou associations qui les remplissent déjà recevront le badge
            sans notification de masse.
          </Alert>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Famille" id={ids.family}>
              <select id={ids.family} value={family} onChange={(e) => changeFamily(e.target.value as BadgeFamily)} className={selectClasses} disabled={!!from}>
                {Object.keys(settings.families).map((f) => (
                  <option key={f} value={f}>
                    {FAMILY_LABELS[f as BadgeFamily]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Critère" id={ids.criterion}>
              <select id={ids.criterion} value={criterion} onChange={(e) => setCriterion(e.target.value)} className={selectClasses}>
                {rule.criteria.map((c) => (
                  <option key={c} value={c}>
                    {criterionLabel(c)}
                  </option>
                ))}
              </select>
            </Field>
            {rule.ref && (
              <Field label={rule.ref === "category" ? "Catégorie de mission" : "Domaine"} id={ids.ref}>
                <select id={ids.ref} value={refKey} onChange={(e) => setRefKey(e.target.value)} className={selectClasses} required>
                  <option value="">Choisir…</option>
                  {refs.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Seuil" id={ids.threshold}>
              <input id={ids.threshold} type="number" min={1} max={10000} required value={threshold} onChange={(e) => setThreshold(e.target.value)} className={fieldClasses} />
            </Field>
            <Field label="Palier" id={ids.tier}>
              <select id={ids.tier} value={tier} onChange={(e) => setTier(e.target.value as BadgeTier | "")} className={selectClasses}>
                <option value="">Sans palier</option>
                {settings.tiers.map((t) => (
                  <option key={t.tier} value={t.tier}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Icône" id={ids.icon}>
              <div className="flex items-center gap-2">
                <select id={ids.icon} value={icon} onChange={(e) => setIcon(e.target.value)} className={selectClasses}>
                  {settings.icons.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
                <BadgeMedal badge={{ icon, tier: tier || null }} size="sm" />
              </div>
            </Field>
          </div>
          <Field label="Nom" id={ids.name}>
            <input id={ids.name} maxLength={120} required value={name} onChange={(e) => setName(e.target.value)} className={fieldClasses} />
          </Field>
          <Field label="Description" id={ids.description}>
            <input id={ids.description} maxLength={255} required value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClasses} />
          </Field>
          {save.isError && <Alert>{getApiErrorMessage(save.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!ready} fullWidth>
            {from ? "Créer et archiver l'ancienne" : "Créer le badge"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Textes et icône seulement : la signification du badge ne change pas. */
function BadgeTextModal({ badge, icons, onClose }: { badge: AdminBadge; icons: string[]; onClose: () => void }) {
  const titleId = useId();
  const ids = { name: useId(), description: useId(), icon: useId() };
  const [name, setName] = useState(badge.name);
  const [description, setDescription] = useState(badge.description);
  const [icon, setIcon] = useState(badge.icon);
  const save = useAdminMutation(() => AdminReputationApi.updateBadge(badge.id, { name: name.trim(), description: description.trim(), icon, version: badge.version }));
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="lg" flush dismissible={!save.isPending}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined, { onSuccess: onClose });
        }}
        className="flex flex-col max-h-[90vh]"
      >
        <ModalHeader titleId={titleId} title="Modifier les textes du badge" subtitle={badge.code} onClose={onClose} />
        <ModalBody className="space-y-3">
          <Field label="Nom" id={ids.name}>
            <input id={ids.name} maxLength={120} required value={name} onChange={(e) => setName(e.target.value)} className={fieldClasses} />
          </Field>
          <Field label="Description" id={ids.description}>
            <input id={ids.description} maxLength={255} required value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClasses} />
          </Field>
          <Field label="Icône" id={ids.icon}>
            <div className="flex items-center gap-2">
              <select id={ids.icon} value={icon} onChange={(e) => setIcon(e.target.value)} className={selectClasses}>
                {icons.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
              <BadgeMedal badge={{ icon, tier: badge.tier }} size="sm" />
            </div>
          </Field>
          {save.isError && <Alert>{getApiErrorMessage(save.error)}</Alert>}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} fullWidth>
            Annuler
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!name.trim() || !description.trim()} fullWidth>
            Enregistrer
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
