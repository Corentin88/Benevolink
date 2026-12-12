import { Outlet, useLocation } from "react-router"; // Outlet = là où React Router affiche la page active
import NavigationBar from "../components/navigation/NavigationBar";
import SkipLink from "../components/navigation/SkipLink";
import EmailVerificationBanner from "../components/EmailVerificationBanner";
import ChatRealtimeBridge from "../components/chat/ChatRealtimeBridge";
import useScrollReset from "./useScrollReset";
import useDocumentTitle from "./useDocumentTitle";
import SiteFooter from "../components/navigation/SiteFooter";

interface AppLayoutProps {
  /**
   * Masque le bandeau de vérification d'e-mail : utilisé pour la page 404,
   * dont l'identité visuelle ne doit pas être modifiée.
   */
  hideEmailBanner?: boolean;
}

/** Layout du site : visiteur, espace bénévole et espace organisateur. */
const AppLayout = ({ hideEmailBanner = false }: AppLayoutProps) => {
  useScrollReset();
  useDocumentTitle();
  const { pathname } = useLocation();
  // Pied de page absent de la 404 (identité visuelle inchangée) et de la messagerie (pleine hauteur)
  const footer = !hideEmailBanner && !pathname.startsWith("/mes-conversations");
  // Le DOCUMENT défile (une seule barre de défilement) ; la barre de navigation est fixe et
  // <main> réserve sa hauteur (pt-16). Aucun conteneur de hauteur imposée autour des pages.
  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      <SkipLink />
      <ChatRealtimeBridge />
      <NavigationBar />

      <main
        id="contenu"
        tabIndex={-1}
        className="flex-1 pt-16 focus:outline-none"
      >
        {!hideEmailBanner && <EmailVerificationBanner />}
        <Outlet />
      </main>
      {footer && <SiteFooter />}
    </div>
  );
};

export default AppLayout;
