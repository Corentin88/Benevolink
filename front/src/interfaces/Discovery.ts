/**
 * Lot 8 — découverte, carte, favoris, personnalisation (contrat d'API).
 * « Type d'événement » = catalogue `domain` lié à l'événement ; « domaine associatif » = domaine
 * de l'association ; « catégorie de mission » = `skill_category`.
 */

export type DiscoveryMode = "events" | "missions";
export type Urgency = "recruiting" | "needed" | "urgent" | null;
export type Phase = "before" | "during" | "after";
export type PeriodKey = "today" | "tomorrow" | "weekend" | "week" | "month" | "custom";
export type SortKey = "relevance" | "distance" | "date" | "newest" | "seats" | "urgency" | "compatibility";
export type AvailabilityFilter = "all" | "available" | "waitlist";
export type DurationKey = "lt2" | "2to4" | "4to8" | "gt8";
export type TimeOfDayKey = "morning" | "afternoon" | "evening" | "night";
export type PracticalKey = "meal" | "drinks" | "parking" | "accessible" | "training" | "equipment" | "transport" | "expenses";

/** Critères de recherche, tels que dans l'URL (/recherche?…) et les recherches enregistrées. */
export interface SearchCriteria {
  mode?: DiscoveryMode;
  q?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  place?: string;
  /** minLng,minLat,maxLng,maxLat */
  bbox?: string;
  period?: PeriodKey;
  from?: string;
  to?: string;
  types?: string[];
  domains?: string[];
  categories?: string[];
  skills?: string[];
  organizations?: number[];
  availability?: AvailabilityFilter;
  duration?: DurationKey[];
  timeOfDay?: TimeOfDayKey[];
  phase?: Phase[];
  urgency?: Exclude<Urgency, null>[];
  practical?: PracticalKey[];
  sort?: SortKey;
  page?: number;
  limit?: number;
}

export interface CardImage {
  mediaId: number | null;
  /** Ancienne image externe (avant le lot 8) */
  url: string | null;
  alt: string | null;
}

export interface OrganizationRef {
  id: number;
  name: string;
}

export interface EventCardData {
  id: number;
  name: string;
  demo?: boolean;
  status: "published" | "in_progress" | "end" | "cancelled";
  start: string | null;
  end: string | null;
  timezone: string;
  organization: OrganizationRef | null;
  types: string[];
  categories: string[];
  city: string | null;
  distanceKm: number | null;
  located: boolean;
  freeSeats: number;
  hasMissions: boolean;
  full: boolean;
  waitlist: boolean;
  urgency: Urgency;
  image: CardImage | null;
  favorite: boolean;
  /** Favori historique dont l'événement n'est plus visible */
  unavailable?: boolean;
}

export interface PracticalInfo {
  meal?: boolean;
  drinks?: boolean;
  parking?: boolean;
  accessible?: boolean;
  training?: boolean;
  equipment?: boolean;
  transport?: boolean;
  expenses?: boolean;
  dressCode?: string;
  minAge?: number;
}

export interface MissionCardData {
  slotId: number;
  taskId: number;
  name: string;
  description: string | null;
  phase: Phase;
  category: string | null;
  categories: string[];
  start: string;
  end: string;
  durationMinutes: number;
  event: {
    id: number;
    name: string;
    demo?: boolean;
    timezone: string;
    types: string[];
    organization: OrganizationRef | null;
    image: CardImage | null;
  };
  city: string | null;
  distanceKm: number | null;
  specificAddress: boolean;
  capacity: number;
  freeSeats: number;
  availability: "open" | "full" | "closed" | "cancelled" | "past";
  urgency: Urgency;
  skills: string[];
  practical: PracticalInfo;
  favorite: boolean;
  /** Favori historique dont l'événement n'est plus visible */
  unavailable?: boolean;
}

export interface WidenSuggestion {
  key: string;
  label: string;
  params: Record<string, string | null>;
}

export interface SearchResponse<T = EventCardData | MissionCardData> {
  mode: DiscoveryMode;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  items: T[];
  unlocated: number;
  corrections: { from: string; to: string }[];
  widen: WidenSuggestion[];
}

export interface Suggestions {
  events: { id: number; name: string; city: string | null }[];
  organizations: OrganizationRef[];
  missions: { taskId: number; name: string; eventId: number; eventName: string }[];
  terms: string[];
}

export interface MapPoint {
  kind: "event" | "mission";
  eventId: number;
  slotIds: number[];
  lat: number;
  lng: number;
  name: string;
  demo?: boolean;
  urgency: Urgency;
  freeSeats: number;
  specificAddress: boolean;
  /** Début de l'événement (ou premier créneau de la mission) */
  start?: string | null;
  organizationName?: string | null;
}

export interface MapResponse {
  total: number;
  clustered: boolean;
  unlocated: number;
  points: MapPoint[];
  clusters: { lat: number; lng: number; count: number }[];
}

export interface DiscoveryFilters {
  types: string[];
  domains: string[];
  categories: { name: string; label: string }[];
  skills: string[];
}

export interface GeoResult {
  label: string;
  city: string;
  postcode: string;
  lat: number;
  lng: number;
}

export interface HomeSection {
  key: string;
  title: string;
  kind: DiscoveryMode;
  items: EventCardData[] | MissionCardData[];
  seeAll: Record<string, string> | null;
}

export interface HomeShortcuts {
  managedToDecide: number;
  /** Événement unique concerné par les candidatures à traiter (lien direct), sinon null */
  decideEventId?: number | null;
  /** Événement unique concerné par les présences à enregistrer, sinon null */
  attendanceEventId?: number | null;
  managedEvents: number;
  myApplications: number;
  offers: number;
  reconfirmations: number;
  attendanceToRecord: number;
  reviewsToDo: number;
  canCreateEvent: boolean;
}

export interface HomeResponse {
  sections: HomeSection[];
  pending: string[];
  personalized: boolean;
  location: { label: string | null; source: "query" | "place" | null };
  shortcuts: HomeShortcuts | null;
  nextMission: {
    slotId: number;
    taskName: string;
    eventId: number;
    eventName: string;
    start: string;
    end: string;
    timezone: string;
  } | null;
  availableSections: { key: string; title: string }[];
}

export interface FavoriteIds {
  events: number[];
  slots: number[];
  organizations: number[];
}

export type FavoriteTab = "events" | "missions" | "organizations";

export interface FollowedOrganization {
  demo?: boolean;
  id: number;
  name: string;
  city: string | null;
  verified: boolean;
  upcomingEvents: number;
  followers: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export type SavedSearchAlert = "off" | "immediate" | "daily" | "weekly";

export interface SavedSearch {
  id: number;
  name: string;
  criteria: Record<string, string | string[]>;
  alert: SavedSearchAlert;
  alertEmail: boolean;
  newCount: number;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface SearchHistoryEntry {
  id: number;
  query: string;
  createdAt: string;
}

export interface UserPlace {
  id: number;
  name: string;
  label: string;
  lat: number;
  lng: number;
  radiusKm: number;
  isPrimary: boolean;
}

export interface DiscoveryPreferences {
  personalization: boolean;
  searchHistory: boolean;
  rememberFilters: boolean;
  homeSections: string[] | null;
  preferredCategories: string[];
}

export type CalendarItemKind =
  | "assignment"
  | "application"
  | "waitlist"
  | "offer"
  | "reconfirmation"
  | "completed"
  | "cancelled"
  | "favorite";

export interface CalendarItem {
  key: string;
  kind: CalendarItemKind;
  start: string;
  end: string;
  timezone: string;
  eventId: number;
  eventName: string;
  taskName: string | null;
  slotId: number | null;
  city: string | null;
  status: string;
}

export interface EventMedia {
  id: number;
  alt: string | null;
  width: number;
  height: number;
  variants: number[];
  status?: "quarantined" | "available" | "rejected" | "infected";
}
