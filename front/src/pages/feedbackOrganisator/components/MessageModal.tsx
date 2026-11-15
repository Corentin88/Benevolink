import { useState } from 'react';
import type { MessageTarget } from '../../../interfaces/Feedback';

interface MessageModalProps {
  target: MessageTarget;
  onClose: () => void;
  onConfirm: (texte: string, withReco: boolean) => void;
}

export default function MessageModal({ target, onClose, onConfirm }: MessageModalProps) {

  const [texte, setTexte] = useState(''); // texte du message
  const [withReco, setWithReco] = useState(false); // checkbox recommander en même temps

  // construit le texte selon la target (MessageTarget)
  function buildLabel(): string {
    if (target.kind === 'single') return `${target.volunteer.first_name} ${target.volunteer.last_name}`;
    if (target.kind === 'task') return `tous les bénévoles · ${target.task.name}`;
    return "tous les bénévoles de l'événement";
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/30 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl p-5">

        {/* En-tête */}
        <div className="flex items-start justify-between mb-4">
          <div>
            <p className="text-xs text-gray-400">Message à</p>
            <p className="text-sm font-semibold text-gray-900">{buildLabel()}</p>
          </div>
          <button onClick={onClose} className="text-gray-300 hover:text-gray-600 text-xl">×</button>
        </div>

        {/* Zone de texte */}
        <textarea
          autoFocus
          rows={4}
          maxLength={2000} // aligné sur la validation serveur (CreateFeedbackOrganizationDto)
          placeholder="Écris ton message…"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          className="w-full px-3 py-2.5 text-sm text-gray-800 border border-gray-200 rounded-xl resize-none focus:outline-none focus:border-gray-400 placeholder:text-gray-300"
        />

        {/* Checkbox recommander en même temps */}
        <label className="flex items-center gap-2 mt-3 text-sm text-gray-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={withReco}
            onChange={(e) => setWithReco(e.target.checked)}
            className="accent-green-600"
          />
          Recommander en même temps
        </label>

        {/* Boutons */}
        <div className="flex gap-2 mt-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium border border-gray-200 text-gray-500 hover:border-gray-400"
          >
            Annuler
          </button>
          <button
            disabled={!texte.trim()}
            onClick={() => onConfirm(texte, withReco)}
            className={`flex-1 py-2.5 rounded-xl text-sm font-medium transition
              ${texte.trim() ? 'bg-gray-900 text-white hover:bg-gray-700' : 'bg-gray-100 text-gray-300 cursor-not-allowed'}`}
          >
            Envoyer →
          </button>
        </div>
      </div>
    </div>
  );
}
