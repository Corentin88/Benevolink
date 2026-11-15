/**
 * Navigation par espace utilisateur.
 *
 * Un compte peut accéder à plusieurs espaces (BL-IDENT-01) : les espaces sont
 * calculés à partir de l'utilisateur, jamais choisis librement. Aujourd'hui ils
 * découlent du rôle unique renvoyé par l'API ; quand les appartenances
 * d'association existeront (lot 2), seule `getUserSpaces` devra évoluer.
 *
 * Rappel : masquer un lien n'est pas une sécurité. Les droits restent
 * vérifiés par l'API et par <PrivateRoute>.
 */
import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  Building2,
  CalendarPlus,
  CalendarSearch,
  History,
  LayoutDashboard,
  Mail,
  Map as MapIcon,
  ShieldCheck,
  Sparkles,
  Tags,
  UserRound,
  Users,
} from "lucide-react";
import type { User } from "../interfaces/User";

export type UserSpace = "volunteer" | "organizer" | "admin";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Correspondance exacte de l'URL pour l'état actif */
  end?: boolean;
}

export interface NavSection {
  space: UserSpace | "public" | "account";
  title: string;
  items: NavItem[];
}

type SessionUser = Pick<User, "id" | "role"> | null | undefined;

export const SPACE_LABELS: Record<UserSpace, string> = {
  volunteer: "Espace bénévole",
  organizer: "Espace organisateur",
  admin: "Administration",
};

/** Espaces auxquels l'utilisateur a effectivement droit (miroir des PrivateRoute). */
export function getUserSpaces(user: SessionUser): UserSpace[] {
  switch (user?.role) {
    case "volunteer":
      return ["volunteer"];
    case "organisator":
      return ["organizer"];
    case "admin":
      // Les routes organisateur acceptent le rôle admin (App.tsx et API club/event)
      return ["admin", "organizer"];
    default:
      return [];
  }
}

/** Liens principaux, visibles dans la barre (desktop) et en tête du menu mobile. */
export const PUBLIC_NAV: NavItem[] = [
  { label: "Événements", to: "/", icon: CalendarSearch, end: true },
  { label: "Carte", to: "/geo-localisation", icon: MapIcon },
];

/** Liens propres à chaque espace (menu compte + menu mobile). */
export function getSpaceNav(space: UserSpace): NavItem[] {
  switch (space) {
    case "volunteer":
      return [
        { label: "Mon profil", to: "/profile-benevole/ProfileMain", icon: UserRound },
        { label: "Mes compétences", to: "/profile-benevole/ProfileSkills", icon: Sparkles },
        { label: "Mes missions", to: "/profile-benevole/ProfileHistory", icon: History },
      ];
    case "organizer":
      return [
        { label: "Mes associations", to: "/mes-associations", icon: Building2 },
        { label: "Créer un événement", to: "/event/create", icon: CalendarPlus },
        { label: "Notifications", to: "/notifications", icon: BellRing },
      ];
    case "admin":
      return [{ label: "Administration", to: "/admin", icon: ShieldCheck }];
  }
}

/** Raccourci mis en avant dans la barre desktop pour chaque espace. */
export function getSpaceShortcut(space: UserSpace, user: SessionUser): NavItem | null {
  switch (space) {
    case "volunteer":
      return { label: "Mon espace", to: "/profile-benevole/ProfileMain", icon: UserRound };
    case "organizer":
      return user?.id ? { label: "Mes associations", to: "/mes-associations", icon: Building2 } : null;
    case "admin":
      return { label: "Administration", to: "/admin", icon: ShieldCheck };
  }
}

/**
 * Liens communs à tout utilisateur connecté, quel que soit son espace :
 * invitations à gérer une association et transferts de propriété reçus.
 * « Mes associations » y figure aussi lorsque l'espace organisateur ne le
 * propose pas déjà (gestionnaire invité ayant le rôle bénévole).
 */
export function getAccountNav(user: SessionUser): NavItem[] {
  if (!user?.id) return [];
  const spaces = getUserSpaces(user);
  return [
    ...(spaces.includes("organizer")
      ? []
      : [{ label: "Mes associations", to: "/mes-associations", icon: Building2 }]),
    { label: "Invitations", to: "/invitations", icon: Mail },
  ];
}

export function getNavSections(user: SessionUser): NavSection[] {
  const sections: NavSection[] = getUserSpaces(user).map((space) => ({
    space,
    title: SPACE_LABELS[space],
    items: getSpaceNav(space),
  }));
  const accountItems = getAccountNav(user);
  if (accountItems.length > 0) {
    sections.push({ space: "account", title: "Mon compte", items: accountItems });
  }
  return sections;
}

/** Navigation de l'espace d'administration (AdminLayout). */
export const ADMIN_NAV: NavItem[] = [
  { label: "Tableau de bord", to: "/admin", icon: LayoutDashboard, end: true },
  { label: "Utilisateurs", to: "/admin/users", icon: Users },
  { label: "Associations", to: "/admin/associations", icon: Building2 },
  { label: "Domaines", to: "/admin/domains", icon: Tags },
];
