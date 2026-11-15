import { useState, useEffect } from "react";
import { useScrollStore } from "../../store/scroll.store";

const THRESHOLD = 150; // Seuil de détection de direction 150px

const useScrollDirection = () => {
  const [scrollDirection, setScrollDirection] = useState<"up" | "down">("up"); // Direction du scroll
  const [lastScrollY, setLastScrollY] = useState(0); // Dernière position du scroll

  // On récupère la ref du <main> depuis le store Zustand
  const mainRef = useScrollStore((state) => state.mainRef);

  useEffect(() => {
    // mainRef?.current est l'élément <main> du DOM
    // Si il n'existe pas encore (ex: composant pas encore monté), on sort
    const el = mainRef?.current;
    if (!el) return;

    const handleScroll = () => {
      const currentScrollY = el.scrollTop;

      // Si on est tout en haut, on force "up" (navbar toujours visible)
      if (currentScrollY < 10) {
        setScrollDirection("up");
        setLastScrollY(currentScrollY);
        return;
      }
     const diff = currentScrollY - lastScrollY; // Différence de position, permet de savoir si on descend ou on monte

      // On compare avec la dernière position connue
      if (diff > THRESHOLD) {
        setScrollDirection("down"); // on descend → cache la navbar
        setLastScrollY(currentScrollY); // On met à jour la dernière position
      } else if (diff < 0) {
        setScrollDirection("up"); // on remonte → affiche la navbar
        setLastScrollY(currentScrollY); // On met à jour la dernière position
      }


    };

    // passive permet d'optimiser le scroll en ne bloquant pas l'exécution, si false le scroll est bloqué
    el.addEventListener("scroll", handleScroll, { passive: true });

    // Nettoyage : on retire l'écouteur quand le composant se démonte
    return () => el.removeEventListener("scroll", handleScroll);


  }, [lastScrollY, mainRef, mainRef?.current]); // On écoute les changements de lastScrollY, mainRef et mainRef?.current, ce qui permet de détecter les changements de scroll

  return scrollDirection;
};

export default useScrollDirection;
