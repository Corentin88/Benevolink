import { NavLink } from "react-router";
import { Award, Settings2 } from "lucide-react";
import { navPillClasses } from "../navigation/navLinkClasses";

/** Navigation de la gestion d'une association : équipe et paramètres / réputation et récompenses. */
export default function ClubManageNav({ clubId }: { clubId: number }) {
  const tabs = [
    { to: `/club/${clubId}/gestion`, label: "Équipe et paramètres", icon: Settings2, end: true },
    { to: `/club/${clubId}/gestion/reputation`, label: "Réputation et récompenses", icon: Award, end: false },
  ];
  return (
    <nav aria-label="Gestion de l'association" className="border-b border-line">
      <ul className="flex gap-1 overflow-x-auto pb-2">
        {tabs.map((tab) => (
          <li key={tab.to} className="shrink-0">
            <NavLink to={tab.to} end={tab.end} className={navPillClasses}>
              <tab.icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
