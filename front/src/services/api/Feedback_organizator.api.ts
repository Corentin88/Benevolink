
import type { Feedback, FeedbackApiResponse, FeedbackNotification, FeedbackOrganization } from "../../interfaces/Feedback";
import { api } from "../utils/axios-client";

export class FeedbackOrganizatorApi {

    static async getNotifications(): Promise<FeedbackNotification[]> {
        const { data } = await api.get('feedback/notifications');
        return data;
    }
    static async getFeedbacks(eventId: number): Promise<FeedbackApiResponse> {
        const { data } = await api.get(`feedback/${eventId}`);
        return data;
    }

    static async createFeedback(eventId: number, payload: Feedback[]): Promise<FeedbackOrganization[]> {
        const { data } = await api.post(`feedback/${eventId}`, payload);
        return data;

    }


}
