interface ConfirmModalProps {
  totalVolunteers:  number; // nombre total de bénévoles dans l'événement
  totalRecos  : number; // nombre de bénévoles qui SERONT recommandés (feedbackState.size)
  onClose:          () => void; // fonction pour fermer la modale
  onConfirm:        () => void; // fonction pour confirmer la validation
}

export default function ConfirmModal({ totalVolunteers, totalRecos, onClose, onConfirm }: ConfirmModalProps) {

  // Le nombre de bénévoles qui ne seront PAS recommandés.
  const nonRecommanges = totalVolunteers - totalRecos;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/30 backdrop-blur-sm"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl p-5">

        {/* ── Icône + titre ── */}
        <div className="text-center mb-5">
          <div className="w-12 h-12 rounded-full bg-green-50 flex items-center justify-center mx-auto mb-3">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <h2 className="text-base font-semibold text-gray-900">Valider les feedbacks ?</h2>
          <p className="text-xs text-gray-400 mt-1">Cette action est définitive.</p>
        </div>

        {/* ── Résumé ── */}
        <div className="bg-gray-50 rounded-xl p-4 mb-5 space-y-2">

          {/* Ligne "recommandés" — toujours affichée */}
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-600 flex items-center gap-2">
              {/* Petit point vert */}
              <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
              Recommandés
            </span>
            <span className="font-semibold text-green-700">{totalRecos}</span>
          </div>

          {/* Ligne "non recommandés" — affichée seulement si au moins 1 */}
          {/* "{nonRecommanges > 0 && <.../>}" = affiche seulement si la condition est vraie */}
          {nonRecommanges > 0 && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-gray-600 flex items-center gap-2">
                {/* Petit point gris  */}
                <span className="w-2 h-2 rounded-full bg-gray-300 inline-block" />
                Sans recommandation
              </span>
              <span className="font-semibold text-gray-400">{nonRecommanges}</span>
            </div>
          )}
        </div>

        {/* ── Boutons ── */}
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium border border-gray-200 text-gray-500 hover:border-gray-400 transition-colors"
          >
            Annuler
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium bg-green-600 text-white hover:bg-green-700 transition-colors"
          >
            Confirmer →
          </button>
        </div>
      </div>
    </div>
  );
}
