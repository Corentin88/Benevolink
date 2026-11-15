import { useEffect, useRef } from "react";
import { Outlet } from "react-router"; // Outlet = là où React Router affiche la page active
import NavigationBar from "./components/NavigationBar";
import { useScrollStore } from "./store/scroll.store";

const AppLayout = () => {
  // On crée la ref qui pointe vers l'élément <main>
  const mainRef = useRef<HTMLElement>(null);

  // On récupère la fonction pour enregistrer cette ref dans le store Zustand
  const setMainRef = useScrollStore((state) => state.setMainRef);

  // On enregistre la ref dans le store Zustand
  useEffect(() => {
    setMainRef(mainRef);
  }, [setMainRef]);

  return (
    <div className="h-screen flex flex-col">
      <NavigationBar />

      <main ref={mainRef} className="flex-1 overflow-y-auto pt-16">
        {/* Outlet = là où React Router affiche la page active */}
        <Outlet />
      </main>
    </div>
  );
};

export default AppLayout;
