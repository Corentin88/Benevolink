import { useEffect } from "react";
import { useLocation, useNavigationType } from "react-router";

/**
 * Le document est le seul conteneur de défilement : une nouvelle page s'ouvre en haut, une ancre
 * (#section) est laissée à la page, le retour arrière (POP) garde la restauration du navigateur.
 */
export default function useScrollReset() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (hash || navigationType === "POP") return;
    window.scrollTo(0, 0);
    // Seul un changement de page déclenche la remise en haut (pas un changement de filtre ?q=)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
}
