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

/** Rubriques du menu « Mon compte » (recette UX : menu compact à sous-menus). */
export type MenuGroupKey = "volunteer" | "organizer" | "discovery" | "account";

export interface MenuGroup {
  key: MenuGroupKey;
  title: string;
  /** Résumé affiché sous le titre de la rubrique */
  hint: string;
  icon: LucideIcon;
  items: NavItem[];
}

/**
 * Menu compte : quatre rubriques au plus, chacune ouverte dans le même panneau.
 * Visibilité = espaces réels du compte (miroir de PrivateRoute / OrganizerRoute) :
 * - bénévole et « Favoris et recherches » : comptes non admin ;
 * - organisateur : membre d'une association, délégué d'un événement ou admin ;
 *   sinon, tout compte non admin peut y créer une association ;
 * - « Mon compte et paramètres » : tout compte connecté.
 * `isMember` : membre d'une association (ou admin), seul à pouvoir créer un événement.
 */
export function getMenuGroups(user: SessionUser, isOrganizer = false, isMember = isOrganizer): MenuGroup[] {
  if (!user?.id) return [];
  const admin = user.role === "admin";
  const member = isMember || admin;
  const groups: MenuGroup[] = [];

  if (!admin) {
    groups.push({
      key: "volunteer",
      title: SPACE_LABELS.volunteer,
      hint: "Profil, candidatures, missions",
      icon: UserRound,
      items: [
        { label: "Mon profil", to: "/profile-benevole/ProfileMain", icon: UserRound },
        { label: "Compétences et intérêts", to: "/profile-benevole/ProfileSkills", icon: Sparkles },
        { label: "Mes candidatures", to: "/mes-candidatures", icon: ClipboardList },
        { label: "Mes engagements", to: "/mes-engagements", icon: CalendarRange },
        { label: "Mes missions", to: "/profile-benevole/ProfileHistory", icon: History },
        { label: "Changements d'horaires", to: "/mes-reconfirmations", icon: CalendarClock },
        { label: "Mes conversations", to: "/mes-conversations", icon: MessageCircle },
        { label: "Mon engagement", to: "/mon-engagement", icon: Award },
      ],
    });
  }

  if (isOrganizer || admin) {
    groups.push({
      key: "organizer",
      title: SPACE_LABELS.organizer,
      hint: "Associations, événements, évaluations",
      icon: Building2,
      items: [
        { label: "Mes associations", to: "/mes-associations", icon: Building2 },
        { label: "Mes événements", to: "/mes-evenements", icon: CalendarDays },
        // Création réservée aux membres d'une association (un délégué n'a aucun droit global)
        ...(member ? [{ label: "Créer un événement", to: "/event/create", icon: CalendarPlus }] : []),
        // Tout compte peut créer une association, y compris un délégué non membre
        ...(member ? [] : [{ label: "Créer une association", to: "/club/create", icon: Building2 }]),
        { label: "Évaluations à faire", to: "/notifications", icon: ClipboardCheck },
      ],
    });
  } else {
    groups.push({
      key: "organizer",
      title: SPACE_LABELS.organizer,
      hint: "Créer une association",
      icon: Building2,
      items: [{ label: "Créer une association", to: "/club/create", icon: Building2 }],
    });
  }

  if (!admin) {
    groups.push({
      key: "discovery",
      title: "Favoris et recherches",
      hint: "Favoris, recherches enregistrées",
      icon: Heart,
      items: [
        { label: "Mes favoris", to: "/mes-favoris", icon: Heart },
        { label: "Mes recherches", to: "/mes-recherches", icon: BookmarkCheck },
      ],
    });
  }

  groups.push({
    key: "account",
    title: "Mon compte et paramètres",
    hint: "Notifications, invitations, paramètres",
    icon: Settings,
    items: [
      { label: "Mes notifications", to: "/mes-notifications", icon: Bell },
      { label: "Modération et signalements", to: "/moderation", icon: ShieldAlert },
      { label: "Invitations", to: "/invitations", icon: Mail },
      { label: "Paramètres du compte", to: "/parametres", icon: Settings },
    ],
  });
  return groups;
}

/** Rubrique contenant l'URL courante (sous-menu ouvert d'emblée). */
export function groupForPath(groups: MenuGroup[], pathname: string): MenuGroupKey | null {
  const hit = groups.find((g) =>
    g.items.some((item) => (item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`))),
  );
  return hit?.key ?? null;
}

/**
 * Raccourcis de la barre desktop. « Mes associations » n'y figure plus : il est dans la
 * rubrique « Espace organisateur » du menu compte.
 */
export function getSpaceShortcut(space: UserSpace, user: SessionUser): NavItem | null {
  switch (space) {
    case "volunteer":
      return { label: "Mon espace", to: "/profile-benevole/ProfileMain", icon: UserRound };
    case "organizer":
      return null;
    case "admin":
      return user?.id ? { label: "Administration", to: "/admin", icon: ShieldCheck } : null;
  }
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
