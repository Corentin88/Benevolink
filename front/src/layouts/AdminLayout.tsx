import { useEffect, useRef } from "react";
import { Link, Navigate, NavLink, Outlet } from "react-router";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import NavigationBar from "../components/navigation/NavigationBar";
import SkipLink from "../components/navigation/SkipLink";
import LogoutButton from "../components/navigation/LogoutButton";
import { navPillClasses, navRowClasses } from "../components/navigation/navLinkClasses";
import { ADMIN_NAV } from "../config/navigation";
import { useAuthStore } from "../store/auth.store";
import { useScrollStore } from "../store/scroll.store";

/**
 * Layout de l'administration : barre du site + menu latéral (desktop)
 * ou onglets défilants (mobile). L'accès est contrôlé par <PrivateRoute>
 * et par l'API ; la vérification ci-dessous évite seulement un rendu inutile.
 */
const AdminLayout = () => {
  const user = useAuthStore((state) => state.user);
  const mainRef = useRef<HTMLElement>(null);
  const setMainRef = useScrollStore((state) => state.setMainRef);

  useEffect(() => {
    setMainRef(mainRef);
  }, [setMainRef]);

  if (user && user.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="h-screen flex flex-col bg-canvas text-ink">
      <SkipLink />
      <NavigationBar />

      <div className="flex-1 flex min-h-0 pt-16">
        {/* Menu latéral — desktop */}
        <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-surface border-r border-line">
          <div className="flex items-center gap-2 px-5 py-5">
            <span className="w-8 h-8 rounded-lg bg-brand-100 text-brand-700 flex items-center justify-center" aria-hidden="true">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <span className="font-semibold text-ink">Administration</span>
          </div>

          <nav aria-label="Administration" className="flex-1 px-3">
            <ul className="space-y-1">
              {ADMIN_NAV.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} className={navRowClasses}>
                    <item.icon className="w-4 h-4" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="px-3 py-4 border-t border-line space-y-1">
            <Link to="/" className={navRowClasses({ isActive: false })}>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Retour au site
            </Link>
            <LogoutButton />
          </div>
        </aside>

        <main
          id="contenu"
          ref={mainRef}
          tabIndex={-1}
          className="flex-1 overflow-y-auto focus:outline-none"
        >
          {/* Onglets — mobile et tablette */}
          <nav
            aria-label="Administration"
            className="lg:hidden sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-line"
          >
            <ul className="flex gap-1 overflow-x-auto px-4 py-2">
              {ADMIN_NAV.map((item) => (
                <li key={item.to} className="shrink-0">
                  <NavLink to={item.to} end={item.end} className={navPillClasses}>
                    <item.icon className="w-4 h-4" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
