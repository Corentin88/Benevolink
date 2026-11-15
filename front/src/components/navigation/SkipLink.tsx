/** Lien d'évitement : premier élément focalisable, visible uniquement au clavier. */
const SkipLink = () => (
  <a
    href="#contenu"
    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-brand-600 focus:text-white focus:text-sm focus:font-medium focus:shadow-card-hover"
  >
    Aller au contenu
  </a>
);

export default SkipLink;
