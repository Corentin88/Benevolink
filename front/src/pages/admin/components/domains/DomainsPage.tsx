import { useId, useState } from "react";
import { Check, Pencil, Plus, Tags, Trash2, X } from "lucide-react";
import {
  useGetDomain,
  useCreateDomain,
  useDeleteDomain,
  useUpdateDomain,
} from "../../../../services/hooks/use-domain.service";
import DeleteModal from "../../../../components/DeleteModal";
import SectionHeader from "../../../../components/ui/SectionHeader";
import SearchField from "../../../../components/ui/SearchField";
import Card from "../../../../components/ui/Card";
import Button from "../../../../components/ui/Button";
import LoadingState from "../../../../components/ui/LoadingState";
import UiEmptyState from "../../../../components/ui/EmptyState";

const capitalize = (str: string) => str.charAt(0).toUpperCase() + str.slice(1);

const inputClasses =
  "w-full h-10 bg-surface border border-line-strong rounded-xl px-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition";

const iconButton =
  "p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

const DomainsPage = () => {
  const { data: domains = [], isLoading, isError } = useGetDomain();
  const { mutate: createDomain, isPending: isCreating } = useCreateDomain();
  const { mutate: deleteDomain, isPending: isDeleting } = useDeleteDomain();
  const { mutate: updateDomain, isPending: isUpdating } = useUpdateDomain();

  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [domainToDelete, setDomainToDelete] = useState<string | null>(null);
  const newDomainId = useId();

  const filtered = domains.filter((domain) =>
    domain.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const handleCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    createDomain(trimmed, { onSuccess: () => setNewName("") });
  };

  const startEdit = (name: string) => {
    setEditingName(name);
    setEditValue(name);
  };

  const confirmEdit = () => {
    if (!editingName || !editValue.trim() || editValue === editingName) {
      setEditingName(null);
      return;
    }
    updateDomain(
      { oldName: editingName, newName: editValue.trim() },
      { onSuccess: () => setEditingName(null) },
    );
  };

  const confirmDelete = () => {
    if (!domainToDelete) return;
    deleteDomain(domainToDelete, { onSuccess: () => setDomainToDelete(null) });
  };

  return (
    <div className="max-w-3xl">
      <SectionHeader
        title="Domaines d'activité"
        description={`${domains.length} domaine${domains.length > 1 ? "s" : ""} enregistré${domains.length > 1 ? "s" : ""}`}
      />

      {/* Création */}
      <Card elevated className="mb-5">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            handleCreate();
          }}
        >
          <div className="flex-1">
            <label htmlFor={newDomainId} className="block text-sm font-medium text-ink mb-1.5">
              Nouveau domaine
            </label>
            <input
              id={newDomainId}
              type="text"
              placeholder="Ex. Environnement"
              value={newName}
              onChange={(e) => setNewName(capitalize(e.target.value))}
              className={inputClasses}
            />
          </div>
          <Button
            type="submit"
            disabled={!newName.trim()}
            loading={isCreating}
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
          >
            Ajouter
          </Button>
        </form>
      </Card>

      <SearchField
        label="Rechercher un domaine"
        value={search}
        onChange={setSearch}
        className="mb-4"
      />

      {isLoading ? (
        <LoadingState label="Chargement des domaines…" />
      ) : isError ? (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          Impossible de charger les domaines.
        </p>
      ) : filtered.length === 0 ? (
        <UiEmptyState
          icon={<Tags className="w-8 h-8" />}
          title="Aucun domaine trouvé"
          description={domains.length === 0 ? "Ajoutez un premier domaine d'activité." : "Modifiez la recherche."}
        />
      ) : (
        <Card as="ul" flush elevated className="divide-y divide-line">
          {filtered.map((domain) => (
            <li key={domain.name} className="flex items-center justify-between gap-2 px-4 py-3">
              {editingName === domain.name ? (
                <form
                  className="flex items-center gap-2 flex-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    confirmEdit();
                  }}
                >
                  <label htmlFor={`edit-${domain.name}`} className="sr-only">
                    Nouveau nom du domaine {domain.name}
                  </label>
                  <input
                    id={`edit-${domain.name}`}
                    autoFocus
                    value={editValue}
                    onChange={(e) => setEditValue(capitalize(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingName(null);
                    }}
                    className={inputClasses}
                  />
                  <button
                    type="submit"
                    disabled={isUpdating}
                    aria-label="Enregistrer"
                    className={`${iconButton} text-brand-600 hover:bg-brand-50`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(null)}
                    aria-label="Annuler la modification"
                    className={`${iconButton} text-ink-subtle hover:text-ink hover:bg-gray-100`}
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <>
                  <span className="text-sm font-medium text-ink">{domain.name}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(domain.name)}
                      aria-label={`Renommer le domaine ${domain.name}`}
                      className={`${iconButton} text-ink-subtle hover:text-ink hover:bg-gray-100`}
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDomainToDelete(domain.name)}
                      aria-label={`Supprimer le domaine ${domain.name}`}
                      className={`${iconButton} text-ink-subtle hover:text-red-700 hover:bg-red-50`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </Card>
      )}

      <DeleteModal
        isOpen={domainToDelete !== null}
        title="Supprimer le domaine"
        message={`Êtes-vous sûr de vouloir supprimer le domaine « ${domainToDelete ?? ""} » ?`}
        loading={isDeleting}
        onConfirm={confirmDelete}
        onCancel={() => setDomainToDelete(null)}
      />
    </div>
  );
};

export default DomainsPage;
