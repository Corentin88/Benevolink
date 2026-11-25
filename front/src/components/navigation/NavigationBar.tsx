import { useCallback, useId, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { CircleUser, Menu, UserRoundPen, X } from "lucide-react";
import { useAuthStore } from "../../store/auth.store";
import { useRefreshToken } from "../../services/hooks/use-auth.service";
import { useIsOrganizer } from "../../services/hooks/use-account.service";
import useScrollDirection from "../../services/hooks/use-scrolldirection";
import { useDismiss } from "../../services/hooks/use-dismiss";
import { PUBLIC_NAV, getSpaceShortcut, getUserSpaces, type NavItem } from "../../config/navigation";
import { buttonClasses } from "../ui/button.styles";
import AccountMenu from "./AccountMenu";
import NotificationBell from "../notifications/NotificationBell";
import ChatUnreadButton from "../chat/ChatUnreadButton";
import { navPillClasses, navRowClasses } from "./navLinkClasses";

const Brand = () => (
  <Link
    to="/"
    className="flex items-center gap-2 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    aria-label="Bénévolink — accueil"
  >
    <img src="/logo.png" alt="" className="h-10 w-auto object-contain" width={40} height={40} />
    {/* Nom masqué sous 400 px : icônes, compte et menu tiennent dès 320 px */}
    <span className="hidden min-[400px]:inline text-lg font-bold text-ink tracking-tight">Bénévolink</span>
  </Link>
);

/**
 * Barre de navigation du site (visiteur, bénévole, organisateur, admin).
 * Les liens proviennent de config/navigation.ts selon les espaces de l'utilisateur.
 */
const NavigationBar = () => {
  // Restauration de session au chargement : la requête « refresh » ne s'exécute que sans jeton
  // (option `enabled` de useRefreshToken). Le renouvellement d'un jeton expiré est géré par
  // l'intercepteur Axios (401 → refresh → rejeu).
  const { isLoading } = useRefreshToken();
  const user = useAuthStore((state) => state.user);
  const isOrganizer = useIsOrganizer();
  const scrollDirection = useScrollDirection();
  const location = useLocation();

  // Menu mobile lié à la page courante : fermé automatiquement à la navigation
  const [mobileOpenAt, setMobileOpenAt] = useState<string | null>(null);
  const mobileOpen = mobileOpenAt === location.key;
  const closeMobile = () => setMobileOpenAt(null);

  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobilePanelId = useId();
  useDismiss(headerRef, mobileOpen, closeMobile, menuButtonRef);

  const spaces = getUserSpaces(user, isOrganizer);
  const shortcuts = spaces
    .map((space) => getSpaceShortcut(space, user))
    .filter((item): item is NavItem => item !== null);
  // Barre jamais masquée au défilement tant qu'un menu est ouvert
  const [accountOpen, setAccountOpen] = useState(false);
  const onAccountOpenChange = useCallback((open: boolean) => {
    setAccountOpen(open);
    // Un seul panneau ouvert à la fois
    if (open) setMobileOpenAt(null);
  }, []);
  const hidden = scrollDirection === "down" && !mobileOpen && !accountOpen;

  return (
    <header
      ref={headerRef}
      className={`fixed top-0 inset-x-0 z-50 bg-surface/95 backdrop-blur border-b border-line transition-transform duration-300 ease-in-out ds-motion ${
        hidden ? "-translate-y-full" : "translate-y-0"
      }`}
    >
      <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center gap-2 sm:gap-4">
        <Brand />

        {/* Liens principaux — desktop */}
        <nav aria-label="Navigation principale" className="hidden lg:flex items-center gap-1 ml-4">
          {[...PUBLIC_NAV, ...shortcuts].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navPillClasses}>
              <item.icon className="w-4 h-4" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {isLoading ? (
            // Restauration de session en cours : emplacement réservé, sans texte parasite
            <span className="loading loading-spinner loading-sm text-brand-600" role="status" aria-label="Chargement de la session" />
          ) : user ? (
            <>
              {user.role !== "admin" && <ChatUnreadButton />}
              <NotificationBell />
              <AccountMenu onOpenChange={onAccountOpenChange} />
            </>
          ) : (
            <div className="hidden lg:flex items-center gap-2">
              <Link
                to="/choose-signup"
                data-cy="signup-button"
                className={buttonClasses({ variant: "ghost", size: "md" })}
              >
                <UserRoundPen className="w-4 h-4" aria-hidden="true" />
                Inscription
              </Link>
              <Link
                to="/login"
                data-cy="login-button"
                className={buttonClasses({ variant: "primary", size: "md" })}
              >
                <CircleUser className="w-4 h-4" aria-hidden="true" />
                Se connecter
              </Link>
            </div>
          )}

          {/* Bouton du menu mobile */}
          <button
            ref={menuButtonRef}
            type="button"
            id="mobile-menu-button"
            aria-expanded={mobileOpen}
            aria-controls={mobilePanelId}
            aria-label={mobileOpen ? "Fermer le menu" : "Ouvrir le menu"}
            onClick={() => setMobileOpenAt(mobileOpen ? null : location.key)}
            className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl text-ink hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Menu mobile : liens principaux seulement. Les rubriques du compte et la déconnexion
          sont dans « Mon compte » (visible à toutes les tailles), sans doublon ni double défilement. */}
      {mobileOpen && (
        <div
          id={mobilePanelId}
          className="lg:hidden border-t border-line bg-surface max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain px-4 py-3 shadow-card"
        >
          <nav aria-label="Navigation principale (mobile)">
            <ul className="space-y-1">
              {[...PUBLIC_NAV, ...shortcuts].map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} onClick={closeMobile} className={navRowClasses}>
                    <item.icon className="w-4 h-4" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          {!user && (
            <div className="mt-3 pt-3 border-t border-line grid grid-cols-2 gap-2">
              <Link to="/choose-signup" onClick={closeMobile} className={buttonClasses({ variant: "secondary", fullWidth: true })}>
                Inscription
              </Link>
              <Link to="/login" onClick={closeMobile} className={buttonClasses({ variant: "primary", fullWidth: true })}>
                Connexion
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
};

export default NavigationBar;
