import { useId, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { ChevronDown, CircleUser } from "lucide-react";
import { useAuthStore } from "../../store/auth.store";
import { getNavSections, getUserSpaces, SPACE_LABELS } from "../../config/navigation";
import { useIsOrganizationMember, useIsOrganizer } from "../../services/hooks/use-account.service";
import { useDismiss } from "../../services/hooks/use-dismiss";
import LogoutButton from "./LogoutButton";
import { navRowClasses } from "./navLinkClasses";

/**
 * Menu « Mon compte » : liens de chaque espace autorisé + déconnexion.
 * Visible à toutes les tailles d'écran, pour que la déconnexion soit
 * toujours accessible.
 */
const AccountMenu = () => {
  const user = useAuthStore((state) => state.user);
  const isOrganizer = useIsOrganizer();
  const isMember = useIsOrganizationMember();
  const location = useLocation();
  // Le menu est lié à la page où il a été ouvert : il se ferme à la navigation
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.key;

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useDismiss(containerRef, open, () => setOpenAt(null), buttonRef);

  if (!user) return null;
  const sections = getNavSections(user, isOrganizer, isMember);
  // Activités cumulées, ex. « Espace bénévole · Espace organisateur »
  const activities = getUserSpaces(user, isOrganizer)
    .map((space) => SPACE_LABELS[space])
    .join(" · ");

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-cy="profile-dropdown"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Mon compte"
        onClick={() => setOpenAt(open ? null : location.key)}
        className="inline-flex items-center gap-2 h-10 pl-1.5 pr-2 sm:pr-3 rounded-full border border-line-strong bg-surface text-ink hover:border-gray-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span className="w-7 h-7 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center" aria-hidden="true">
          <CircleUser className="w-5 h-5" />
        </span>
        <span className="hidden sm:inline text-sm font-medium">Mon compte</span>
        <ChevronDown
          className={`w-4 h-4 text-ink-subtle transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-surface rounded-2xl border border-line shadow-card-hover p-2 z-50"
        >
          <p className="px-3 pt-2 pb-3 text-xs text-ink-subtle border-b border-line mb-2">
            Vos espaces : <span className="font-semibold text-ink">{activities}</span>
          </p>

          {sections.map((section) => (
            <nav key={section.space} aria-label={section.title} className="mb-2">
              <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                {section.title}
              </p>
              <ul>
                {section.items.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.end} className={navRowClasses}>
                      <item.icon className="w-4 h-4" aria-hidden="true" />
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="border-t border-line pt-2">
            <LogoutButton />
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountMenu;
