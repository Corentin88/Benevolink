import { Link } from "react-router";

const linkClasses = "rounded text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

/** Pied de page discret : accès à la page Accessibilité (et à ses réglages) depuis chaque page. */
const SiteFooter = () => (
  <footer className="border-t border-line bg-surface">
    <nav aria-label="Informations" className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4 text-sm sm:px-6 lg:px-8">
      <span className="font-medium text-ink">Bénévolink</span>
      <Link to="/accessibilite" className={linkClasses} data-cy="footer-accessibility">
        Accessibilité et affichage
      </Link>
      <Link to="/conditions" className={linkClasses}>
        Conditions d'utilisation
      </Link>
    </nav>
  </footer>
);

export default SiteFooter;
