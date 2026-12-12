import { useEffect, useId, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight, CircleUser, ShieldCheck } from "lucide-react";
import { useAuthStore } from "../../store/auth.store";
import { getAccountLinks, getMenuGroups, getUserSpaces, groupForPath, SPACE_LABELS, type MenuGroupKey } from "../../config/navigation";
import { useIsOrganizationMember, useIsOrganizer } from "../../services/hooks/use-account.service";
import { useDismiss } from "../../services/hooks/use-dismiss";
import { useProfil } from "../../services/hooks/use-profil.service";
import Avatar from "../ui/Avatar";
import LogoutButton from "./LogoutButton";
import { navRowClasses } from "./navLinkClasses";

interface AccountMenuProps {
  /** Informe la barre (qui ne se masque pas au défilement tant que le menu est ouvert). */
  onOpenChange?: (open: boolean) => void;
}

/**
 * Menu « Mon compte » compact : rubriques des espaces (config/navigation.ts, droits réels du
 * compte), chacune ouverte en sous-menu dans le même panneau avec retour au menu principal, puis
 * trois liens directs (Mon profil, Paramètres, Invitations). Bouton : photo de profil réelle
 * (cache du profil partagé, mis à jour après modification), initiales à défaut.
 * Déconnexion toujours visible en pied de panneau ; une seule zone défilante (liste), jamais la
 * page derrière (overscroll contenu). Fermeture : clic extérieur, Échap, navigation.
 */
const AccountMenu = ({ onOpenChange }: AccountMenuProps) => {
  const user = useAuthStore((state) => state.user);
  const isOrganizer = useIsOrganizer();
  const isMember = useIsOrganizationMember();
  const profile = useProfil(!!user?.id).data;
  const location = useLocation();
  // Le menu est lié à la page où il a été ouvert : il se ferme à la navigation
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.key;
  const [view, setView] = useState<MenuGroupKey | null>(null);
  // Rubrique d'où l'on revient : le focus y retourne
  const [returnTo, setReturnTo] = useState<MenuGroupKey | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = () => setOpenAt(null);
  useDismiss(containerRef, open, close, buttonRef);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  // Focus à chaque changement de vue : bouton « Retour » d'un sous-menu, ou rubrique quittée
  useEffect(() => {
    if (!open) return;
    const root = viewRef.current;
    if (!root) return;
    const target =
      view !== null
        ? root.querySelector<HTMLElement>("[data-menu-back]")
        : returnTo
          ? root.querySelector<HTMLElement>(`[data-menu-group="${returnTo}"]`)
          : null;
    target?.focus();
  }, [open, view, returnTo]);

  if (!user) return null;
  const groups = getMenuGroups(user, isOrganizer, isMember);
  const accountLinks = getAccountLinks(user);
  const activeGroup = groupForPath(groups, location.pathname);
  const current = view ? groups.find((g) => g.key === view) : undefined;
  // Activités cumulées, ex. « Espace bénévole · Espace organisateur »
  const activities = getUserSpaces(user, isOrganizer)
    .map((space) => SPACE_LABELS[space])
    .join(" · ");

  const toggle = () => {
    if (open) return close();
    setView(null);
    setReturnTo(null);
    setOpenAt(location.key);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-cy="profile-dropdown"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Mon compte"
        onClick={toggle}
        className="inline-flex items-center gap-2 h-10 pl-1.5 pr-2 sm:pr-3 rounded-full border border-line-strong bg-surface text-ink hover:border-gray-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        {/* Taille fixe : aucun décalage de la barre entre initiales et photo */}
        {profile ? (
          <Avatar src={profile.profil_picture} first={profile.first_name} last={profile.last_name} size="xs" />
        ) : (
          // Profil en chargement ou absent (compte admin) : pictogramme par défaut, même taille
          <span className="w-7 h-7 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center" aria-hidden="true">
            <CircleUser className="w-5 h-5" />
          </span>
        )}
        <span className="hidden sm:inline text-sm font-medium">Mon compte</span>
        <ChevronDown
          className={`w-4 h-4 text-ink-subtle transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          data-cy="account-menu"
          // Mobile : panneau pleine largeur sous la barre ; ≥ sm : menu ancré au bouton
          className="fixed inset-x-3 top-[4.25rem] sm:absolute sm:left-auto sm:top-full sm:right-0 sm:mt-2 sm:w-80 flex max-h-[calc(100dvh-5rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card-hover z-50"
        >
          <div ref={viewRef} className="flex min-h-0 flex-1 flex-col">
            {current ? (
              <>
                <div className="shrink-0 border-b border-line p-2">
                  <button
                    type="button"
                    data-menu-back
                    onClick={() => {
                      setReturnTo(current.key);
                      setView(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Menu principal
                  </button>
                  <p className="flex items-center gap-2 px-3 pt-2 pb-1 text-sm font-semibold text-ink">
                    <current.icon className="h-4 w-4 text-brand-600" aria-hidden="true" />
                    {current.title}
                  </p>
                </div>
                <nav aria-label={current.title} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 ds-menu-view">
                  <ul>
                    {current.items.map((item) => (
                      <li key={item.to}>
                        <NavLink to={item.to} end={item.end} onClick={close} className={navRowClasses}>
                          <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 truncate">{item.label}</span>
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </nav>
              </>
            ) : (
              <>
                <p className="shrink-0 border-b border-line px-5 py-3 text-xs text-ink-subtle">
                  Vos espaces : <span className="font-semibold text-ink">{activities}</span>
                </p>
                <nav aria-label="Mon compte" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 ds-menu-view">
                  <ul>
                    {user.role === "admin" && (
                      <li>
                        <NavLink to="/admin" onClick={close} className={navRowClasses}>
                          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {SPACE_LABELS.admin}
                        </NavLink>
                      </li>
                    )}
                    {groups.map((group) => {
                      const active = activeGroup === group.key;
                      return (
                        <li key={group.key}>
                          <button
                            type="button"
                            data-menu-group={group.key}
                            data-cy={`menu-group-${group.key}`}
                            onClick={() => setView(group.key)}
                            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                              active ? "bg-brand-50" : "hover:bg-gray-100"
                            }`}
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                active ? "bg-brand-100 text-brand-700" : "bg-gray-100 text-ink-muted"
                              }`}
                              aria-hidden="true"
                            >
                              <group.icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-ink">{group.title}</span>
                              <span className="block truncate text-xs text-ink-subtle">{group.hint}</span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {accountLinks.length > 0 && (
                    <ul className="mt-1 border-t border-line pt-1" aria-label="Compte" data-cy="account-links">
                      {accountLinks.map((item) => (
                        <li key={item.to}>
                          <NavLink to={item.to} end={item.end} onClick={close} className={navRowClasses}>
                            <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 truncate">{item.label}</span>
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </nav>
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-line p-2">
            <LogoutButton />
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountMenu;
