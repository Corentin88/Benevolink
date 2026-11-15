import { Link } from "react-router";
import BackButton, { type BackButtonProps } from "./BackButton";
import useScrollDirection from "../services/hooks/use-scrolldirection";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backButton?: BackButtonProps;
  action?: {
    label: string;
    to: string;
    className?: string;
    icon?: React.ReactNode;  // ← <Plus />, <Pencil />, n'importe quelle icône
  };
  maxWidth?: string;
  children?: React.ReactNode; // Permet d'ajouter du contenu supplémentaire
}


const PageHeader = ({
  title,
  subtitle,
  backButton,
  action,
  maxWidth = "max-w-8xl",
  children,
}: PageHeaderProps) => {

  const scrollDirection = useScrollDirection(); // On écoute les changements de scroll

  return (
    <div className="sticky top-0 z-30 overflow-hidden">
    <header
      className={`
        bg-white border-b border-gray-100  px-4 py-5 sm:px-6 lg:px-8
        transition-transform duration-300 ease-in-out
        ${scrollDirection === "down" ? "-translate-y-full" : "translate-y-0"}
      `}
    >
      <div className={`${maxWidth} mx-auto`}>

        {/* Bouton retour — toutes les props passées directement à BackButton */}
        {backButton && (
          <BackButton
            fallbackTo={backButton.fallbackTo}
            label={backButton.label}
            className={backButton.className}
          />
        )}

        {/*
          Sur mobile : colonne (titre en haut, bouton en bas)
          Sur desktop : ligne (titre à gauche, bouton à droite)
        */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">

          <div>
            <h1 className="text-xl sm:text-3xl font-bold text-gray-900">
              {title}
            </h1>
            {subtitle && (
              <p className="text-sm text-gray-400 mt-0.5">
                {subtitle}
              </p>
            )}
          </div>

          {/* Bouton d'action, absent si action n'est pas fourni */}
          {action && (
            <Link
              to={action.to}
              className={action.className || ""}
            >
              {action.icon && action.icon}
              {action.label}
            </Link>
          )}

        </div>
        {/* children permet d'ajouter du contenu supplémentaire */}
        {children && (
          <div className="mt-3">
            {children}
          </div>
        )}
      </div>
    </header>
    </div>
  );
};

export default PageHeader;
