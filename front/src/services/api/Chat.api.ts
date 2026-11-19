import type {
  AcksResponse,
  ChatMessage,
  ChatPreferences,
  ChatRoomDetail,
  CoOrganizersResponse,
  FeaturedBadgesResponse,
  MentionTargets,
  MessagePage,
  ParticipantsResponse,
  PendingTransfer,
  RoomFilter,
  RoomPage,
  TransferHistory,
} from "../../interfaces/Chat";
import { api } from "../utils/axios-client";

const quiet = { skipNotFoundRedirect: true } as const;

/**
 * Chat événementiel. Écritures par REST (le serveur revérifie chaque droit) ; le temps réel ne
 * fait que diffuser (voir `services/chat/chat-socket.ts`).
 */
export class ChatApi {
  // ── Salons ──
  static async rooms(params: { filter?: RoomFilter; q?: string; cursor?: number; limit?: number }): Promise<RoomPage> {
    const { data } = await api.get("chat/rooms", { params, ...quiet });
    return data;
  }
  static async unreadCount(): Promise<{ total: number; rooms: number }> {
    const { data } = await api.get("chat/unread-count");
    return data;
  }
  static async room(roomId: number): Promise<ChatRoomDetail> {
    const { data } = await api.get(`chat/rooms/${roomId}`, quiet);
    return data;
  }
  static async roomOfEvent(eventId: number): Promise<ChatRoomDetail> {
    const { data } = await api.get(`event/${eventId}/chat`, quiet);
    return data;
  }
  static async participants(roomId: number, taskId?: number): Promise<ParticipantsResponse> {
    const { data } = await api.get(`chat/rooms/${roomId}/participants`, { params: { taskId }, ...quiet });
    return data;
  }

  // ── Messages ──
  static async messages(
    roomId: number,
    params: { before?: number; after?: number; around?: number; limit?: number },
  ): Promise<MessagePage> {
    const { data } = await api.get(`chat/rooms/${roomId}/messages`, { params, ...quiet });
    return data;
  }
  static async messagesByIds(roomId: number, ids: number[]): Promise<{ items: ChatMessage[] }> {
    const { data } = await api.get(`chat/rooms/${roomId}/messages`, { params: { ids: ids.join(",") }, ...quiet });
    return data;
  }
  static async search(roomId: number, q: string, before?: number): Promise<{ items: ChatMessage[]; nextCursor: number | null }> {
    const { data } = await api.get(`chat/rooms/${roomId}/search`, { params: { q, before }, ...quiet });
    return data;
  }
  /** `clientId` (UUID) : un renvoi après coupure ne crée jamais de doublon */
  static async send(
    roomId: number,
    body: { clientId: string; body: string; replyToId?: number; mentions?: MentionTargets },
  ): Promise<ChatMessage> {
    const { data } = await api.post(`chat/rooms/${roomId}/messages`, body, quiet);
    return data;
  }
  static async announce(
    roomId: number,
    body: { clientId: string; title: string; body: string; requiresAck?: boolean; mentions?: MentionTargets },
  ): Promise<ChatMessage> {
    const { data } = await api.post(`chat/rooms/${roomId}/announcements`, body, quiet);
    return data;
  }
  static async announcements(roomId: number, before?: number): Promise<{ items: ChatMessage[]; nextCursor: number | null }> {
    const { data } = await api.get(`chat/rooms/${roomId}/announcements`, { params: { before }, ...quiet });
    return data;
  }
  static async pins(roomId: number): Promise<{ items: ChatMessage[] }> {
    const { data } = await api.get(`chat/rooms/${roomId}/pins`, quiet);
    return data;
  }
  static async edit(
    messageId: number,
    body: { body: string; title?: string; mentions?: MentionTargets; version?: number },
  ): Promise<ChatMessage> {
    const { data } = await api.patch(`chat/messages/${messageId}`, body, quiet);
    return data;
  }
  static async remove(messageId: number): Promise<ChatMessage> {
    const { data } = await api.delete(`chat/messages/${messageId}`, quiet);
    return data;
  }
  static async react(messageId: number, emoji: string, active: boolean): Promise<ChatMessage> {
    const { data } = await api.post(`chat/messages/${messageId}/reactions`, { emoji, active }, quiet);
    return data;
  }
  static async pin(messageId: number): Promise<ChatMessage> {
    const { data } = await api.post(`chat/messages/${messageId}/pin`, undefined, quiet);
    return data;
  }
  static async unpin(messageId: number): Promise<ChatMessage> {
    const { data } = await api.post(`chat/messages/${messageId}/unpin`, undefined, quiet);
    return data;
  }
  static async ack(messageId: number): Promise<ChatMessage> {
    const { data } = await api.post(`chat/messages/${messageId}/ack`, undefined, quiet);
    return data;
  }
  static async acks(messageId: number): Promise<AcksResponse> {
    const { data } = await api.get(`chat/messages/${messageId}/acks`, quiet);
    return data;
  }

  // ── Lecture, silencieux ──
  static async markRead(roomId: number, messageId?: number): Promise<{ roomId: number; unread: number }> {
    const { data } = await api.post(`chat/rooms/${roomId}/read`, { messageId }, quiet);
    return data;
  }
  static async markAllRead(roomId: number): Promise<{ roomId: number; unread: number }> {
    const { data } = await api.post(`chat/rooms/${roomId}/read-all`, undefined, quiet);
    return data;
  }
  static async mute(roomId: number, muted: boolean): Promise<{ roomId: number; muted: boolean }> {
    const { data } = await api.post(`chat/rooms/${roomId}/mute`, { muted }, quiet);
    return data;
  }

  // ── Préférences et badges mis en avant ──
  static async preferences(): Promise<ChatPreferences> {
    const { data } = await api.get("chat/preferences");
    return data;
  }
  static async updatePreferences(patch: Partial<ChatPreferences>): Promise<ChatPreferences> {
    const { data } = await api.patch("chat/preferences", patch);
    return data;
  }
  static async featuredBadges(): Promise<FeaturedBadgesResponse> {
    const { data } = await api.get("chat/featured-badges");
    return data;
  }
  /** `null` = sélection automatique */
  static async setFeaturedBadges(codes: string[] | null): Promise<FeaturedBadgesResponse> {
    const { data } = await api.put("chat/featured-badges", { codes });
    return data;
  }

  // ── Responsabilités événementielles (7a) ──
  static async coOrganizers(eventId: number): Promise<CoOrganizersResponse> {
    const { data } = await api.get(`event/${eventId}/co-organizers`, quiet);
    return data;
  }
  static async designate(eventId: number, userId: number): Promise<CoOrganizersResponse> {
    const { data } = await api.post(`event/${eventId}/co-organizers`, { userId }, quiet);
    return data;
  }
  static async removeCoOrganizer(eventId: number, userId: number, reason?: string): Promise<CoOrganizersResponse> {
    const { data } = await api.post(`event/${eventId}/co-organizers/${userId}/remove`, { reason }, quiet);
    return data;
  }
  static async transfers(eventId: number): Promise<TransferHistory> {
    const { data } = await api.get(`event/${eventId}/principal-transfers`, quiet);
    return data;
  }
  static async proposeTransfer(eventId: number, userId: number): Promise<TransferHistory> {
    const { data } = await api.post(`event/${eventId}/principal-transfers`, { userId }, quiet);
    return data;
  }
  static async myTransfers(): Promise<PendingTransfer[]> {
    const { data } = await api.get("principal-transfers/mine");
    return data;
  }
  static async acceptTransfer(id: number) {
    const { data } = await api.post(`principal-transfers/${id}/accept`, undefined, quiet);
    return data;
  }
  static async declineTransfer(id: number) {
    const { data } = await api.post(`principal-transfers/${id}/decline`, undefined, quiet);
    return data;
  }
  static async cancelTransfer(id: number) {
    const { data } = await api.post(`principal-transfers/${id}/cancel`, undefined, quiet);
    return data;
  }
}
