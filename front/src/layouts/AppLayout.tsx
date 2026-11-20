import { useEffect, useRef } from "react";
import { Outlet } from "react-router"; // Outlet = là où React Router affiche la page active
import NavigationBar from "../components/navigation/NavigationBar";
import SkipLink from "../components/navigation/SkipLink";
import EmailVerificationBanner from "../components/EmailVerificationBanner";
import ChatRealtimeBridge from "../components/chat/ChatRealtimeBridge";
import { useScrollStore } from "../store/scroll.store";

interface AppLayoutProps {
  /**
   * Masque le bandeau de vérification d'e-mail : utilisé pour la page 404,
   * dont l'identité visuelle ne doit pas être modifiée.
   */
  hideEmailBanner?: boolean;
}

/** Layout du site : visiteur, espace bénévole et espace organisateur. */
const AppLayout = ({ hideEmailBanner = false }: AppLayoutProps) => {
  // Ref vers <main> : c'est lui qui défile (la navbar se masque au défilement)
  const mainRef = useRef<HTMLElement>(null);
  const setMainRef = useScrollStore((state) => state.setMainRef);

  useEffect(() => {
    setMainRef(mainRef);
  }, [setMainRef]);

  return (
    <div className="h-screen flex flex-col bg-canvas text-ink">
      <SkipLink />
      <ChatRealtimeBridge />
      <NavigationBar />

      <main
        id="contenu"
        ref={mainRef}
        tabIndex={-1}
        className="flex-1 overflow-y-auto pt-16 focus:outline-none"
      >
        {!hideEmailBanner && <EmailVerificationBanner />}
        <Outlet />
      </main>
    </div>
  );
};

export default AppLayout;
