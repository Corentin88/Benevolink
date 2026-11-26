import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";

export interface BackButtonProps {
  fallbackTo?: string;
  label?: string;
  className?: string;
}

const BackButton = ({
  fallbackTo,
  label = "Retour",
  className = "",
}: BackButtonProps) => {
  const navigate = useNavigate();

  const handleClick = () => {
    if (fallbackTo) {
      navigate(fallbackTo);
    } else {
      navigate(-1);
    }
  };

  return (
    <button
      onClick={handleClick}
      className={`flex items-center justify-center gap-1 font-semibold text-sm text-gray-600 hover:text-gray-900 mb-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${className}`}
    >
      <ArrowLeft size={18} />
      {label}
    </button>
  );
};

export default BackButton;
