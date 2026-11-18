import { NavLink, Outlet } from "react-router";
import { Award, Gauge, LayoutDashboard, MessageSquareText } from "lucide-react";
import { navPillClasses } from "../../components/navigation/navLinkClasses";

const TABS = [
  { to: "", label: "Vue d'ensemble", icon: LayoutDashboard, end: true },
  { to: "badges", label: "Mes badges", icon: Award },
  { to: "karma", label: "Historique du karma", icon: Gauge },
  { to: "evaluations", label: "Mes évaluations", icon: MessageSquareText },
];

/** Espace « Mon engagement » : karma, badges et évaluations du bénévole connecté. */
const EngagementLayout = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
    <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-4">Mon engagement</h1>

    <nav aria-label="Mon engagement" className="mb-6 border-b border-line">
      <ul className="flex gap-1 overflow-x-auto pb-2">
        {TABS.map((tab) => (
          <li key={tab.label} className="shrink-0">
            <NavLink to={tab.to} end={tab.end} className={navPillClasses}>
              <tab.icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>

    <Outlet />
  </div>
);

export default EngagementLayout;
