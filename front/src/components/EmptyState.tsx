import { Link } from "react-router";
import { Plus } from "lucide-react";

interface EmptyStateProps {
  title: string;
  description: string;
  warningMessage: string;
  buttonText: string;
  buttonLink: string;
}

/**
 * @deprecated Utiliser components/ui/EmptyState (Design System).
 * Conservé tel quel car utilisé par la page Notifications (référence protégée) :
 * la migrer modifierait légèrement son état vide (arrondis, icône) — à valider.
 */
const EmptyState = ({
  title ,
  description ,
  warningMessage ,
  buttonText ,
  buttonLink ,
}: EmptyStateProps) => {
  return (
    <div className="bg-white rounded-lg shadow p-12 text-center">
      <div className="max-w-md mx-auto">
        <div className="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <Plus className="w-12 h-12 text-gray-400" />
        </div>
        <h2 className="text-2xl font-semibold text-black mb-2">
          {title}
        </h2>
        <p className="text-gray-600 text-center mb-4">
          {description}
        </p>
        {warningMessage && (
          <p className="text-red-600 mb-6 border-2 border-red-600 rounded-lg p-3 font-semibold text-center">
            {warningMessage}
          </p>
        )}
        <Link
          to={buttonLink}
          className="inline-flex items-center gap-2 bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 transition font-medium"
        >
          {buttonText}
        </Link>
      </div>
    </div>
  );
};

export default EmptyState;
