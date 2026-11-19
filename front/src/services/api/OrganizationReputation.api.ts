import type {
  KarmaHistoryPage,
  OrganizationBadges,
  OrganizationKarma,
  OrganizationModeration,
  OrganizationReputation,
  OrganizationReviewsPage,
  VolunteerProfileInEvent,
  VolunteerReviewsInEventPage,
} from "../../interfaces/Engagement";
import { api } from "../utils/axios-client";

/** Un 404 (association non visible) est affiché dans la section, sans redirection. */
const LOCAL = { skipNotFoundRedirect: true } as const;

/** Réputation et récompenses d'une association : synthèse publique et données de gestion. */
export class OrganizationReputationApi {
  static async reputation(id: number): Promise<OrganizationReputation> {
    const { data } = await api.get(`club/${id}/reputation`, LOCAL);
    return data;
  }

  static async reviews(id: number, params: { cursor?: number; limit?: number }): Promise<OrganizationReviewsPage> {
    const { data } = await api.get(`club/${id}/reviews`, { ...LOCAL, params });
    return data;
  }

  // ── Équipe de l'association (droits vérifiés par l'API) ──

  static async karma(id: number): Promise<OrganizationKarma> {
    const { data } = await api.get(`club/${id}/karma`, LOCAL);
    return data;
  }

  static async karmaHistory(id: number, params: { cursor?: number; limit?: number }): Promise<KarmaHistoryPage> {
    const { data } = await api.get(`club/${id}/karma/history`, { ...LOCAL, params });
    return data;
  }

  static async badges(id: number): Promise<OrganizationBadges> {
    const { data } = await api.get(`club/${id}/badges`, LOCAL);
    return data;
  }

  // ── Profil d'un bénévole, contexte d'un événement de l'équipe (lot 6d.3) ──

  static async volunteerProfile(eventId: number, userId: number): Promise<VolunteerProfileInEvent> {
    const { data } = await api.get(`event/${eventId}/volunteers/${userId}/profile`, LOCAL);
    return data;
  }

  static async volunteerReviews(
    eventId: number,
    userId: number,
    params: { cursor?: number; limit?: number },
  ): Promise<VolunteerReviewsInEventPage> {
    const { data } = await api.get(`event/${eventId}/volunteers/${userId}/reviews`, { ...LOCAL, params });
    return data;
  }

  /** Suivi de modération paginé (curseur) : une liste à la fois (lot 6e). */
  static async moderation(
    id: number,
    params: { kind: "reports" | "decisions"; cursor?: number; limit?: number },
  ): Promise<OrganizationModeration> {
    const { data } = await api.get(`club/${id}/reviews/moderation`, { ...LOCAL, params });
    return data;
  }
}
