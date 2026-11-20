/**
 * Navigation par espace utilisateur.
 *
 * Un compte cumule plusieurs espaces (BL-IDENT-01) sans se reconnecter : tout
 * compte non admin est bénévole ; l'espace organisateur s'ajoute dès qu'il est
 * propriétaire ou gestionnaire d'une association (`isOrganizer`, GET /account,
 * hook `useIsOrganizer`). L'administration reste un rôle global distinct.
 *
 * Rappel : masquer un lien n'est pas une sécurité. Les droits restent
 * vérifiés par l'API et par <PrivateRoute>.
 */
import type { LucideIcon } from "lucide-react";
import {
  Award,
  BookmarkCheck,
  CalendarRange,
  Bell,
  ClipboardCheck,
  Building2,
  CalendarClock,
  ClipboardList,
  CalendarDays,
  CalendarPlus,
  CalendarSearch,
  Heart,
  History,
  LayoutDashboard,
  Mail,
  MessageCircle,
  Map as MapIcon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Tags,
  UserRound,
  Users,
  Flag,
  Shapes,
  ShieldAlert,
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

/**
 * Espaces de l'utilisateur (miroir des PrivateRoute / OrganizerRoute).
 * `isOrganizer` : membre d'au moins une association (fourni par `useIsOrganizer`).
 */
export function getUserSpaces(user: SessionUser, isOrganizer = false): UserSpace[] {
  switch (user?.role) {
    case "volunteer":
      return isOrganizer ? ["volunteer", "organizer"] : ["volunteer"];
    case "admin":
      // Un admin peut gérer toutes les associations (API club/event)
      return ["admin", "organizer"];
    default:
      return [];
  }
}

/** Liens principaux, visibles dans la barre (desktop) et en tête du menu mobile. */
export const PUBLIC_NAV: NavItem[] = [
  { label: "Événements", to: "/", icon: CalendarSearch, end: true },
  { label: "Rechercher", to: "/recherche", icon: Search },
  { label: "Carte", to: "/geo-localisation", icon: MapIcon },
];

/** Liens propres à chaque espace (menu compte + menu mobile). */
export function getSpaceNav(space: UserSpace, isMember = true): NavItem[] {
  switch (space) {
    case "volunteer":
      return [
        { label: "Mon profil", to: "/profile-benevole/ProfileMain", icon: UserRound },
        { label: "Compétences et intérêts", to: "/profile-benevole/ProfileSkills", icon: Sparkles },
        { label: "Mes candidatures", to: "/mes-candidatures", icon: ClipboardList },
        { label: "Mes favoris", to: "/mes-favoris", icon: Heart },
        { label: "Mes recherches", to: "/mes-recherches", icon: BookmarkCheck },
        { label: "Mes engagements", to: "/mes-engagements", icon: CalendarRange },
        { label: "Mes missions", to: "/profile-benevole/ProfileHistory", icon: History },
        { label: "Changements d'horaires", to: "/mes-reconfirmations", icon: CalendarClock },
        { label: "Mes conversations", to: "/mes-conversations", icon: MessageCircle },
        { label: "Mon engagement", to: "/mon-engagement", icon: Award },
      ];
    case "organizer":
      return [
        { label: "Mes associations", to: "/mes-associations", icon: Building2 },
        { label: "Mes événements", to: "/mes-evenements", icon: CalendarDays },
        // Création réservée aux membres d'une association (un délégué n'a aucun droit global)
        ...(isMember ? [{ label: "Créer un événement", to: "/event/create", icon: CalendarPlus }] : []),
        { label: "Évaluations à faire", to: "/notifications", icon: ClipboardCheck },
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
 * Liens communs à tout utilisateur connecté : invitations (gestion d'association,
 * transferts), paramètres du compte, et « Créer une association » tant que
 * l'espace organisateur n'est pas ouvert (tout compte peut en créer une).
 */
export function getAccountNav(user: SessionUser, isOrganizer = false, isMember = isOrganizer): NavItem[] {
  if (!user?.id) return [];
  return [
    ...(isMember || user.role === "admin"
      ? []
      : [{ label: "Créer une association", to: "/club/create", icon: Building2 }]),
    { label: "Mes notifications", to: "/mes-notifications", icon: Bell },
    { label: "Modération et signalements", to: "/moderation", icon: ShieldAlert },
    { label: "Invitations", to: "/invitations", icon: Mail },
    { label: "Paramètres du compte", to: "/parametres", icon: Settings },
  ];
}

export function getNavSections(user: SessionUser, isOrganizer = false, isMember = isOrganizer): NavSection[] {
  const sections: NavSection[] = getUserSpaces(user, isOrganizer).map((space) => ({
    space,
    title: SPACE_LABELS[space],
    items: getSpaceNav(space, isMember || user?.role === "admin"),
  }));
  const accountItems = getAccountNav(user, isOrganizer, isMember);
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
  { label: "Compétences", to: "/admin/skills", icon: Sparkles },
  // Lot 6d.4 : réputation et récompenses
  { label: "Modération", to: "/admin/moderation", icon: Flag },
  { label: "Signalements du chat", to: "/admin/signalements-chat", icon: ShieldAlert },
  { label: "Badges", to: "/admin/badges", icon: Award },
  { label: "Catégories de missions", to: "/admin/categories", icon: Shapes },
  { label: "Modèles de tâches", to: "/admin/modeles", icon: ClipboardList },
];
