import type { NotificationPage } from "../../interfaces/Notification";
import { api } from "../utils/axios-client";

/** Notifications du compte connecté (lot 5a) : le destinataire est déduit du jeton. */
export class NotificationApi {
    static async list(params: { cursor?: number; limit?: number; unread?: boolean }): Promise<NotificationPage> {
        const { data } = await api.get("notifications", { params, skipNotFoundRedirect: true });
        return data;
    }

    static async unreadCount(): Promise<number> {
        const { data } = await api.get<{ unread: number }>("notifications/unread-count");
        return data.unread;
    }

    static async markRead(id: number): Promise<{ unread: number }> {
        const { data } = await api.post(`notifications/${id}/read`, undefined, { skipNotFoundRedirect: true });
        return data;
    }

    static async markAllRead(): Promise<{ unread: number }> {
        const { data } = await api.post("notifications/read-all");
        return data;
    }
}
