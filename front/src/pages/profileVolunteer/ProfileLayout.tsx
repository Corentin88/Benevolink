import { NavLink, Outlet } from "react-router";
import { History, Sparkles, UserRound } from "lucide-react";
import { navPillClasses } from "../../components/navigation/navLinkClasses";

const TABS = [
  { to: "ProfileMain", label: "Profil", icon: UserRound },
  { to: "ProfileSkills", label: "Compétences et intérêts", icon: Sparkles },
  { to: "ProfileHistory", label: "Historique", icon: History },
];

/** Espace bénévole : onglets Profil / Compétences / Historique. */
const ProfileLayout = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
    <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-4">Mon espace bénévole</h1>

    <nav aria-label="Espace bénévole" className="mb-6 border-b border-line">
      <ul className="flex gap-1 overflow-x-auto pb-2">
        {TABS.map((tab) => (
          <li key={tab.to} className="shrink-0">
            <NavLink to={tab.to} className={navPillClasses}>
              <tab.icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>

    <div className="flex justify-center">
      <Outlet />
    </div>
  </div>
);

export default ProfileLayout;
