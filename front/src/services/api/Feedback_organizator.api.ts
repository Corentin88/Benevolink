import type {
  FeedbackApiResponse,
  FeedbackNotification,
  OwnReview,
  VolunteerReviewPayload,
} from "../../interfaces/Feedback";
import { api } from "../utils/axios-client";

/** Évaluation des bénévoles par l'association (lot 6c). */
export class FeedbackOrganizatorApi {
  static async getNotifications(): Promise<FeedbackNotification[]> {
    const { data } = await api.get("reviews/organizer/to-do");
    return data;
  }

  static async getFeedbacks(eventId: number): Promise<FeedbackApiResponse> {
    const { data } = await api.get(`event/${eventId}/reviews/volunteers`);
    return data;
  }

  static async createReview(
    eventId: number,
    userId: number,
    payload: VolunteerReviewPayload,
  ): Promise<OwnReview> {
    const { data } = await api.post(`event/${eventId}/reviews/volunteers/${userId}`, payload);
    return data;
  }

  static async updateReview(
    reviewId: number,
    payload: VolunteerReviewPayload & { version: number },
  ): Promise<OwnReview> {
    const { data } = await api.patch(`reviews/${reviewId}`, payload);
    return data;
  }
}
