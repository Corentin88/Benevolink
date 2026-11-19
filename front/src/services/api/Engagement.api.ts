import type {
  GivenReview,
  KarmaHistoryPage,
  ModerationDecision,
  MyBadges,
  MyKarma,
  MyReport,
  MyReviewsPage,
  OrganizationReviewPayload,
  ReportReason,
} from "../../interfaces/Engagement";
import { api } from "../utils/axios-client";

/** Espace « Mon engagement » : karma, badges et évaluations du compte connecté. */
export class EngagementApi {
  static async karma(): Promise<MyKarma> {
    const { data } = await api.get("karma/me");
    return data;
  }

  static async karmaHistory(params: { cursor?: number; limit?: number }): Promise<KarmaHistoryPage> {
    const { data } = await api.get("karma/me/history", { params });
    return data;
  }

  static async badges(): Promise<MyBadges> {
    const { data } = await api.get("badges/me");
    return data;
  }

  static async reviews(params: { cursor?: number; limit?: number }): Promise<MyReviewsPage> {
    const { data } = await api.get("reviews/mine", { params });
    return data;
  }

  static async reports(): Promise<MyReport[]> {
    const { data } = await api.get("reviews/reports/mine");
    return data;
  }

  static async moderation(reviewId: number): Promise<ModerationDecision[]> {
    const { data } = await api.get(`reviews/${reviewId}/moderation`);
    return data;
  }

  static async submitOrganizationReview(eventId: number, payload: OrganizationReviewPayload): Promise<GivenReview> {
    const { data } = await api.post(`event/${eventId}/reviews/organization`, payload);
    return data;
  }

  static async updateReview(reviewId: number, payload: OrganizationReviewPayload & { version: number }): Promise<GivenReview> {
    const { data } = await api.patch(`reviews/${reviewId}`, payload);
    return data;
  }

  static async respond(reviewId: number, payload: { body: string; version?: number }) {
    const { data } = await api.put(`reviews/${reviewId}/response`, payload);
    return data;
  }

  static async reportReview(reviewId: number, payload: { reason: ReportReason; explanation?: string }) {
    const { data } = await api.post(`reviews/${reviewId}/reports`, payload);
    return data;
  }

  static async reportResponse(responseId: number, payload: { reason: ReportReason; explanation?: string }) {
    const { data } = await api.post(`review-responses/${responseId}/reports`, payload);
    return data;
  }
}
