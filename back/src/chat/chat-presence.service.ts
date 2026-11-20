import { Injectable } from '@nestjs/common';
import { PresenceStatus, presenceStatus } from './chat-message-rules';

/**
 * Présence en mémoire (règle 8) : connexions WebSocket et dernière activité par compte. Jamais
 * persistée ; perdue au redémarrage (tout le monde repasse hors ligne). Une instance backend :
 * plusieurs instances demanderaient un adaptateur partagé (reporté).
 */
@Injectable()
export class ChatPresenceService {
  private readonly sockets = new Map<number, Set<string>>();
  private readonly activity = new Map<number, number>();
  /** Option de confidentialité, relue à la connexion et à chaque modification */
  private readonly hidden = new Set<number>();

  connect(userId: number, socketId: string, hidden: boolean) {
    const set = this.sockets.get(userId) ?? new Set<string>();
    set.add(socketId);
    this.sockets.set(userId, set);
    this.activity.set(userId, Date.now());
    this.setHidden(userId, hidden);
  }

  disconnect(userId: number, socketId: string) {
    const set = this.sockets.get(userId);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) {
      this.sockets.delete(userId);
      this.activity.delete(userId);
    }
  }

  touch(userId: number) {
    if (this.sockets.has(userId)) this.activity.set(userId, Date.now());
  }

  setHidden(userId: number, hidden: boolean) {
    if (hidden) this.hidden.add(userId);
    else this.hidden.delete(userId);
  }

  status(userId: number, now = Date.now()): PresenceStatus {
    return presenceStatus(
      this.sockets.has(userId),
      this.activity.get(userId) ?? null,
      this.hidden.has(userId),
      now,
    );
  }

  statuses(userIds: number[]) {
    const now = Date.now();
    return new Map(userIds.map((id) => [id, this.status(id, now)]));
  }

  isConnected(userId: number) {
    return this.sockets.has(userId);
  }
}
