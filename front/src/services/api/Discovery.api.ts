import type {
  CalendarItem,
  DiscoveryFilters,
  DiscoveryPreferences,
  EventCardData,
  EventMedia,
  FavoriteIds,
  FavoriteTab,
  GeoResult,
  HomeResponse,
  HomeSection,
  MapResponse,
  Paged,
  SavedSearch,
  SavedSearchAlert,
  SearchCriteria,
  SearchHistoryEntry,
  SearchResponse,
  Suggestions,
  UserPlace,
} from "../../interfaces/Discovery";
import { api } from "../utils/axios-client";
import { API_URL } from "../utils/api-url";

/**
 * Critères → paramètres de requête : listes jointes par des virgules, valeurs vides retirées.
 * Les coordonnées sont arrondies à 2 décimales (≈ 1 km) : jamais de GPS exact transmis ni partagé.
 */
export function criteriaToParams(criteria: SearchCriteria | Record<string, unknown>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(criteria)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length) params[key] = value.join(",");
    } else if ((key === "lat" || key === "lng") && typeof value === "number") {
      params[key] = value.toFixed(2);
    } else params[key] = String(value);
  }
  return params;
}

/** URL d'une variante d'image d'événement (400, 800, 1600, 2560 px). */
export function mediaUrl(mediaId: number, width: 400 | 800 | 1600 | 2560 = 800): string {
  return `${API_URL}/media/${mediaId}/w/${width}`;
}

export function mediaSrcSet(mediaId: number, variants: number[] = [400, 800, 1600]): string {
  return variants.map((w) => `${API_URL}/media/${mediaId}/w/${w} ${w}w`).join(", ");
}

export class DiscoveryApi {
  static async search<T = SearchResponse>(criteria: SearchCriteria, signal?: AbortSignal): Promise<T> {
    const { data } = await api.get("discovery/search", { params: criteriaToParams(criteria), signal });
    return data;
  }

  static async map(criteria: SearchCriteria & { zoom?: number }, signal?: AbortSignal): Promise<MapResponse> {
    const { data } = await api.get("discovery/map", { params: criteriaToParams(criteria), signal });
    return data;
  }

  static async suggest(q: string, signal?: AbortSignal): Promise<Suggestions> {
    const { data } = await api.get("discovery/suggest", { params: { q }, signal });
    return data;
  }

  static async preview(eventId: number): Promise<EventCardData> {
    const { data } = await api.get(`discovery/preview/${eventId}`, { skipNotFoundRedirect: true });
    return data;
  }

  static async filters(): Promise<DiscoveryFilters> {
    const { data } = await api.get("discovery/filters");
    return data;
  }

  static async organizations(q: string, signal?: AbortSignal): Promise<{ id: number; name: string }[]> {
    const { data } = await api.get("discovery/organizations", { params: { q }, signal });
    return data;
  }

  static async similar(eventId: number): Promise<EventCardData[]> {
    const { data } = await api.get(`discovery/events/${eventId}/similar`, { skipNotFoundRedirect: true });
    return data;
  }

  static async home(params: { lat?: number; lng?: number } = {}): Promise<HomeResponse> {
    const { data } = await api.get("discovery/home", { params: criteriaToParams(params) });
    return data;
  }

  static async homeSections(keys: string[], params: { lat?: number; lng?: number } = {}): Promise<{ sections: HomeSection[] }> {
    const { data } = await api.get("discovery/home/sections", {
      params: { ...criteriaToParams(params), keys: keys.join(",") },
    });
    return data;
  }

  // ── Géocodage ──
  static async geoSearch(q: string, signal?: AbortSignal): Promise<{ results: GeoResult[]; degraded: boolean }> {
    const { data } = await api.get("geo/search", { params: { q }, signal });
    return data;
  }

  static async geoReverse(lat: number, lng: number): Promise<GeoResult | null> {
    const { data } = await api.get("geo/reverse", { params: { lat: lat.toFixed(3), lng: lng.toFixed(3) }, skipNotFoundRedirect: true });
    return data;
  }

  // ── Favoris et suivis ──
  static async favoriteIds(): Promise<FavoriteIds> {
    const { data } = await api.get("favorites/ids");
    return data;
  }

  static async setEventFavorite(id: number, favorite: boolean): Promise<{ favorite: boolean }> {
    const { data } = favorite
      ? await api.put(`favorites/events/${id}`, undefined, { skipNotFoundRedirect: true })
      : await api.delete(`favorites/events/${id}`, { skipNotFoundRedirect: true });
    return data;
  }

  static async setSlotFavorite(id: number, favorite: boolean): Promise<{ favorite: boolean }> {
    const { data } = favorite
      ? await api.put(`favorites/slots/${id}`, undefined, { skipNotFoundRedirect: true })
      : await api.delete(`favorites/slots/${id}`, { skipNotFoundRedirect: true });
    return data;
  }

  static async setFollow(organizationId: number, follow: boolean): Promise<{ following: boolean; followers: number }> {
    const { data } = follow
      ? await api.put(`club/${organizationId}/follow`)
      : await api.delete(`club/${organizationId}/follow`);
    return data;
  }

  static async followers(organizationId: number): Promise<{ followers: number; following: boolean }> {
    const { data } = await api.get(`club/${organizationId}/followers`);
    return data;
  }

  static async favorites<T>(tab: FavoriteTab, scope: "current" | "history", page = 1): Promise<Paged<T>> {
    const { data } = await api.get("favorites", { params: { tab, scope, page } });
    return data;
  }

  // ── Recherches enregistrées et historique ──
  static async savedSearches(): Promise<SavedSearch[]> {
    const { data } = await api.get("saved-searches");
    return data;
  }

  static async createSavedSearch(body: {
    name: string;
    criteria: Record<string, unknown>;
    alert?: SavedSearchAlert;
    alertEmail?: boolean;
  }): Promise<SavedSearch> {
    const { data } = await api.post("saved-searches", body);
    return data;
  }

  static async updateSavedSearch(
    id: number,
    body: { name?: string; criteria?: Record<string, unknown>; alert?: SavedSearchAlert; alertEmail?: boolean; version: number },
  ): Promise<SavedSearch> {
    const { data } = await api.patch(`saved-searches/${id}`, body);
    return data;
  }

  static async duplicateSavedSearch(id: number): Promise<SavedSearch> {
    const { data } = await api.post(`saved-searches/${id}/duplicate`);
    return data;
  }

  static async deleteSavedSearch(id: number): Promise<void> {
    await api.delete(`saved-searches/${id}`);
  }

  static async markSavedSearchSeen(id: number): Promise<void> {
    await api.post(`saved-searches/${id}/seen`);
  }

  static async searchHistory(): Promise<SearchHistoryEntry[]> {
    const { data } = await api.get("me/search-history");
    return data;
  }

  static async addSearchHistory(query: string): Promise<void> {
    await api.post("me/search-history", { query });
  }

  static async deleteSearchHistory(id?: number): Promise<void> {
    await api.delete(id ? `me/search-history/${id}` : "me/search-history");
  }

  // ── Lieux et préférences ──
  static async places(): Promise<UserPlace[]> {
    const { data } = await api.get("me/places");
    return data;
  }

  static async createPlace(body: Omit<UserPlace, "id" | "isPrimary"> & { isPrimary?: boolean }): Promise<UserPlace> {
    const { data } = await api.post("me/places", body);
    return data;
  }

  static async updatePlace(id: number, body: Partial<Omit<UserPlace, "id">>): Promise<UserPlace> {
    const { data } = await api.patch(`me/places/${id}`, body);
    return data;
  }

  static async deletePlace(id: number): Promise<void> {
    await api.delete(`me/places/${id}`);
  }

  static async preferences(): Promise<DiscoveryPreferences> {
    const { data } = await api.get("me/discovery-preferences");
    return data;
  }

  static async updatePreferences(body: Partial<DiscoveryPreferences>): Promise<DiscoveryPreferences> {
    const { data } = await api.patch("me/discovery-preferences", body);
    return data;
  }

  // ── Engagements ──
  static async calendar(params: { from: string; to: string; favorites?: boolean }): Promise<{ items: CalendarItem[] }> {
    const { data } = await api.get("engagements/calendar", {
      params: { from: params.from, to: params.to, favorites: params.favorites ? 1 : 0 },
    });
    return data;
  }

  static async calendarIcs(): Promise<Blob> {
    const { data } = await api.get("engagements/calendar.ics", { responseType: "blob" });
    return data;
  }

  // ── Galerie ──
  static async eventMedia(eventId: number): Promise<EventMedia[]> {
    const { data } = await api.get(`event/${eventId}/media`, { skipNotFoundRedirect: true });
    return data;
  }

  static async uploadEventMedia(eventId: number, file: File, onProgress?: (ratio: number) => void): Promise<EventMedia> {
    const form = new FormData();
    form.append("file", file);
    const { data } = await api.post(`event/${eventId}/media`, form, {
      skipNotFoundRedirect: true,
      onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    return data;
  }

  static async reorderEventMedia(eventId: number, ids: number[]): Promise<EventMedia[]> {
    const { data } = await api.put(`event/${eventId}/media/order`, { ids }, { skipNotFoundRedirect: true });
    return data;
  }

  static async updateMedia(id: number, alt: string | null): Promise<EventMedia> {
    const { data } = await api.patch(`media/${id}`, { alt }, { skipNotFoundRedirect: true });
    return data;
  }

  static async deleteMedia(id: number): Promise<void> {
    await api.delete(`media/${id}`, { skipNotFoundRedirect: true });
  }
}
