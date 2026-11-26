import { useEffect } from "react";
import { useLocation } from "react-router";

const SITE = "Bénévolink";

/**
 * Titre de l'onglet propre à chaque page (RGAA 8.6) : « <titre de niveau 1> — Bénévolink ».
 * Le premier <h1> du contenu principal est suivi (pages chargées après une requête comprises) ;
 * l'accueil, dont le h1 est le logo, garde le nom du site.
 */
export default function useDocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const main = document.getElementById("contenu");
    if (!main) return;
    const update = () => {
      const h1 = main.querySelector("h1");
      const text = h1?.textContent?.replace(/\s+/g, " ").trim();
      const title = pathname === "/" || !text || text === SITE ? SITE : `${text} — ${SITE}`;
      if (document.title !== title) document.title = title;
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pathname]);
}
