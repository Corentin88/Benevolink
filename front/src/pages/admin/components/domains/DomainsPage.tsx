import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useGetDomain, useCreateDomain, useDeleteDomain, useUpdateDomain } from "../../../../services/hooks/use-domain.service";
import { useState } from "react";
import DeleteModal from "../../../../components/DeleteModal";
import SearchInput from "../shared/SearchInput";

const DomainsPage = () => {
  const { data: domains = [], isLoading } = useGetDomain();
  const { mutate: createDomain, isPending: isCreating } = useCreateDomain();
  const { mutate: deleteDomain } = useDeleteDomain();
  const { mutate: updateDomain } = useUpdateDomain();

  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [domainToDelete, setDomainToDelete] = useState<string | null>(null);

  const filtered = domains.filter((domain) =>
    domain.name.toLowerCase().includes(search.toLowerCase())
  );
 const capitalize = (str: string) =>
  str.charAt(0).toUpperCase() + str.slice(1);

  const handleCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    createDomain(trimmed, {
      onSuccess: () => setNewName(""),
    });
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
      { onSuccess: () => setEditingName(null) }
    );
  };
  const handleDeleteClick = (name: string) => {
    setDomainToDelete(name);
  };
  const confirmDelete = () => {
    if (!domainToDelete) return;
    deleteDomain(domainToDelete, {
      onSuccess: () => setDomainToDelete(null),
    });
  };

  return (
    <div className="max-w-2xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Domaines</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {domains.length} domaine{domains.length > 1 ? "s" : ""} enregistré
            {domains.length > 1 ? "s" : ""}
          </p>
        </div>
      </div>

      {/* Création */}
      <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="Nouveau domaine…"
            value={newName}
            onChange={(e) => setNewName(capitalize(e.target.value))}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
        <button
          onClick={handleCreate}
          disabled={!newName.trim() || isCreating}
          className="flex items-center gap-1.5 px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-40 transition"
        >
          <Plus className="w-4 h-4" />
          Ajouter
        </button>
      </div>


      <SearchInput value={search} onChange={setSearch} placeholder="Rechercher un domaine…" />

      {/* Liste */}
      {isLoading ? (
        <div className="text-sm text-gray-400">Chargement…</div>
      ) : filtered.length === 0 ? (
        <div className="text-sm text-gray-400 py-8 text-center border border-dashed border-gray-200 rounded-lg">
          Aucun domaine trouvé
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map((domain) => (
            <li
              key={domain.name}
              className="flex items-center justify-between bg-white border border-gray-100 rounded-lg px-4 py-3 shadow-sm"
            >
              {editingName === domain.name ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    autoFocus
                    value={editValue}
                    onChange={(e) => setEditValue(capitalize(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") confirmEdit();
                      if (e.key === "Escape") setEditingName(null);
                    }}
                    className="flex-1 border border-green-400 rounded px-2 py-1 text-sm focus:outline-none"
                  />
                  <button
                    onClick={confirmEdit}
                    className="p-1 text-green-600 hover:text-green-800"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setEditingName(null)}
                    className="p-1 text-gray-400 hover:text-gray-600"
                  >
                    <X   className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="text-sm font-medium text-gray-800">
                    {domain.name}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => startEdit(domain.name)}
                      className="p-1.5 text-gray-400 hover:text-gray-700 rounded hover:bg-gray-100 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteClick(domain.name)}
                      className="p-1.5 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <DeleteModal
        isOpen={domainToDelete !== null}
        title="Supprimer le domaine"
        message="Êtes-vous sûr de vouloir supprimer ce domaine ?"
        onConfirm={confirmDelete}
        onCancel={() => setDomainToDelete(null)}
      />
    </div>
  );
};

export default DomainsPage;
