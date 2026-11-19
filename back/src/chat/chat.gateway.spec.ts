import type { Socket } from 'socket.io';
import { ChatGateway } from './chat.gateway';
import { ChatPresenceService } from './chat-presence.service';
import {
  ChatRealtimeService,
  type ChatSocketData,
} from './chat-realtime.service';

/** Passerelle WebSocket : authentification du handshake, droits revérifiés, aucune confiance client. */
describe('ChatGateway (7b)', () => {
  const ORIGIN = 'http://localhost:5173';
  let jwt: { verifyAsync: jest.Mock };
  let sessions: { isActive: jest.Mock };
  let access: { forRoom: jest.Mock; contextsFor: jest.Mock };
  let gateway: ChatGateway;
  let realtime: ChatRealtimeService;

  const socket = (auth: unknown, origin = ORIGIN) => {
    const s = {
      id: `s${Math.random()}`,
      handshake: { auth, headers: { origin } },
      data: {} as ChatSocketData,
      emitted: [] as string[],
      joined: [] as string[],
      disconnected: false,
      emit(event: string) {
        this.emitted.push(event);
        return true;
      },
      join(room: string) {
        this.joined.push(room);
      },
      leave: jest.fn(),
      disconnect() {
        this.disconnected = true;
      },
      to: () => ({ emit: jest.fn() }),
    };
    return s;
  };

  beforeEach(() => {
    process.env.FRONTEND_URL = ORIGIN;
    process.env.SECRET_KEY = 'secret';
    jwt = { verifyAsync: jest.fn() };
    sessions = { isActive: jest.fn() };
    access = { forRoom: jest.fn(), contextsFor: jest.fn() };
    const prisma = {
      chat_preference: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    realtime = new ChatRealtimeService(prisma as never, access as never);
    gateway = new ChatGateway(
      jwt as never,
      sessions as never,
      prisma as never,
      access as never,
      realtime,
      new ChatPresenceService(),
    );
    gateway.afterInit({
      adapter: { rooms: new Map() },
      sockets: new Map(),
      to: () => ({ emit: jest.fn() }),
    } as never);
  });

  it('refuse un handshake sans jeton, avec un jeton invalide ou une origine inconnue', async () => {
    const none = socket({});
    await gateway.handleConnection(none as unknown as Socket);
    expect(none.disconnected).toBe(true);

    jwt.verifyAsync.mockRejectedValue(new Error('bad'));
    const bad = socket({ token: 'x' });
    await gateway.handleConnection(bad as unknown as Socket);
    expect(bad.disconnected).toBe(true);
    expect(bad.emitted).toContain('auth:expired');

    jwt.verifyAsync.mockResolvedValue({
      userId: 1,
      role: 'volunteer',
      exp: Date.now() / 1000 + 600,
    });
    sessions.isActive.mockResolvedValue({ emailVerified: true });
    const foreign = socket({ token: 'x' }, 'https://evil.example');
    await gateway.handleConnection(foreign as unknown as Socket);
    expect(foreign.disconnected).toBe(true);
  });

  it('refuse une session révoquée même avec un jeton bien signé', async () => {
    jwt.verifyAsync.mockResolvedValue({
      userId: 1,
      role: 'volunteer',
      exp: Date.now() / 1000 + 600,
    });
    sessions.isActive.mockResolvedValue(null);
    const s = socket({ token: 'x' });
    await gateway.handleConnection(s as unknown as Socket);
    expect(s.disconnected).toBe(true);
  });

  it('abonnement : droits relus en base pour le compte du jeton, jamais celui du client', async () => {
    jwt.verifyAsync.mockResolvedValue({
      userId: 7,
      role: 'volunteer',
      exp: Date.now() / 1000 + 600,
    });
    sessions.isActive.mockResolvedValue({ emailVerified: true });
    const s = socket({ token: 'x' });
    await gateway.handleConnection(s as unknown as Socket);
    expect(s.disconnected).toBe(false);
    expect(s.joined).toEqual(['user:7']);
    expect(s.emitted).toContain('ready');

    access.forRoom.mockRejectedValue(new Error('404'));
    expect(
      await gateway.subscribe(
        s as unknown as Socket,
        { roomId: 3, userId: 1 } as never,
      ),
    ).toEqual({ ok: false, code: 'CHAT_ROOM_NOT_FOUND' });
    expect(access.forRoom).toHaveBeenCalledWith(3, 7);

    access.forRoom.mockResolvedValue({
      eventId: 30,
      timeline: { state: 'read_only' },
      access: { permissions: { read: true, write: false } },
    });
    expect(
      await gateway.subscribe(s as unknown as Socket, { roomId: 3 }),
    ).toEqual({
      ok: true,
      state: 'read_only',
    });
    expect(s.joined).toContain('room:3');
    expect(
      await gateway.subscribe(s as unknown as Socket, { roomId: 'x' }),
    ).toEqual({
      ok: false,
      code: 'INVALID_ROOM',
    });
  });

  it('jeton expiré : action refusée et socket fermé', async () => {
    jwt.verifyAsync.mockResolvedValue({
      userId: 7,
      role: 'volunteer',
      exp: Date.now() / 1000 + 600,
    });
    sessions.isActive.mockResolvedValue({ emailVerified: true });
    const s = socket({ token: 'x' });
    await gateway.handleConnection(s as unknown as Socket);
    s.data.expiresAt = Date.now() - 1;
    expect(
      await gateway.subscribe(s as unknown as Socket, { roomId: 3 }),
    ).toEqual({
      ok: false,
      code: 'UNAUTHENTICATED',
    });
    expect(s.disconnected).toBe(true);
    gateway.handleDisconnect(s as unknown as Socket);
    gateway.onModuleDestroy();
  });
});
