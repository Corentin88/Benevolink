import type {
  chat_digest_frequency,
  chat_mention_source,
} from 'prisma/generated/prisma/enums';
import type { ChatRole } from './chat-rules';

/**
 * Règles pures des messages (lots 7b-7f) : bornes, édition, réactions, mentions, présence,
 * récapitulatif. Aucune dépendance Prisma ; durées configurées serveur.
 */

const MIN = 60_000;
const H = 60 * MIN;

export const CHAT_LIMITS = {
  /** Texte d'un message ou d'une annonce (règle 3) */
  bodyMax: 4000,
  titleMax: 160,
  /** Modification par l'auteur (règle 3) */
  editWindowMs: 30 * MIN,
  /** Épinglés simultanés par salon (règle 5) */
  pinMax: 10,
  /** Page d'historique */
  pageDefault: 30,
  pageMax: 100,
  /** Mentions structurées par message (garde-fou) */
  mentionUsersMax: 50,
  mentionTasksMax: 10,
  /** Anti-spam : au plus `burst` envois par `burstMs`, `sustained` par `sustainedMs` */
  burst: 8,
  burstMs: 10_000,
  sustained: 60,
  sustainedMs: 5 * MIN,
  /** Réactions : basculements par minute */
  reactionsPerMinute: 60,
} as const;

/** Réactions autorisées (règle 3), sans notification */
export const CHAT_REACTIONS = ['👍', '❤️', '😂', '🎉', '✅', '👀'] as const;
export type ChatReaction = (typeof CHAT_REACTIONS)[number];
export const isReaction = (v: unknown): v is ChatReaction =>
  typeof v === 'string' && (CHAT_REACTIONS as readonly string[]).includes(v);

/** Présence (règle 8) : absent après 5 minutes sans activité */
export const PRESENCE_AWAY_MS = 5 * MIN;
/** Indicateur de saisie : affiché au plus 6 s sans nouveau signal */
export const TYPING_TTL_MS = 6_000;

export type PresenceStatus = 'online' | 'away' | 'offline';

/** Statut affiché : masqué par l'option de confidentialité = hors ligne. */
export function presenceStatus(
  connected: boolean,
  lastActivityAt: number | null,
  hidden: boolean,
  now: number,
): PresenceStatus {
  if (hidden || !connected) return 'offline';
  if (lastActivityAt === null || now - lastActivityAt >= PRESENCE_AWAY_MS)
    return 'away';
  return 'online';
}

export class ChatRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Texte normalisé : fins de ligne unifiées, caractères de contrôle retirés (sauf saut de ligne et
 * tabulation), espaces de bord retirés. Jamais d'HTML interprété (échappé à l'affichage).
 */
export function normalizeText(raw: unknown, max: number): string {
  if (typeof raw !== 'string')
    throw new ChatRuleError('CHAT_BODY_REQUIRED', 'Message vide.');
  const text = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  if (!text) throw new ChatRuleError('CHAT_BODY_REQUIRED', 'Message vide.');
  // Longueur en caractères (points de code), comme le CHECK SQL CHAR_LENGTH
  if ([...text].length > max)
    throw new ChatRuleError(
      'CHAT_BODY_TOO_LONG',
      `${max} caractères au maximum.`,
    );
  return text;
}

/** Fenêtre de modification de l'auteur (30 min après l'envoi). */
export function editableUntil(createdAt: Date): Date {
  return new Date(createdAt.getTime() + CHAT_LIMITS.editWindowMs);
}

export interface MessageStateInput {
  authorId: number | null;
  createdAt: Date;
  deletedAt: Date | null;
  removedAt: Date | null;
}

export const isGone = (m: Pick<MessageStateInput, 'deletedAt' | 'removedAt'>) =>
  m.deletedAt !== null || m.removedAt !== null;

/** Modification : auteur seul, dans les 30 minutes, contenu présent, salon accessible en écriture. */
export function canEdit(
  m: MessageStateInput,
  userId: number,
  writable: boolean,
  now: Date,
): boolean {
  return (
    writable &&
    m.authorId === userId &&
    !isGone(m) &&
    now.getTime() < editableUntil(m.createdAt).getTime()
  );
}

/** Suppression volontaire : auteur seul, tant que le salon est ouvert (règle 3). */
export function canDelete(
  m: MessageStateInput,
  userId: number,
  writable: boolean,
): boolean {
  return writable && m.authorId === userId && !isGone(m);
}

export interface MentionTargets {
  users: number[];
  tasks: number[];
  all: boolean;
}

export const EMPTY_MENTIONS: MentionTargets = {
  users: [],
  tasks: [],
  all: false,
};

/** Cibles demandées par le client, dédoublonnées et bornées (jamais lues dans le texte). */
export function sanitizeMentions(raw: unknown): MentionTargets {
  const obj = (raw ?? {}) as Partial<Record<keyof MentionTargets, unknown>>;
  const ints = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is number => Number.isInteger(x) && x > 0))]
      : [];
  const users = ints(obj.users);
  const tasks = ints(obj.tasks);
  if (users.length > CHAT_LIMITS.mentionUsersMax)
    throw new ChatRuleError('CHAT_TOO_MANY_MENTIONS', 'Trop de mentions.');
  if (tasks.length > CHAT_LIMITS.mentionTasksMax)
    throw new ChatRuleError('CHAT_TOO_MANY_MENTIONS', 'Trop de mentions.');
  return { users, tasks, all: obj.all === true };
}

/**
 * Destinataires d'une mention (règle 1) : participants autorisés seulement, jamais l'auteur.
 * @Tâche (affectés actifs) et @Tous réservés à l'équipe habilitée (`mentionGroups`).
 * Une seule origine par destinataire (priorité : personne > tâche > tous).
 */
export function mentionRecipients(input: {
  authorId: number;
  members: ReadonlyMap<number, ChatRole>;
  targets: MentionTargets;
  /** Affectés actifs par tâche de l'événement */
  taskAssignees: ReadonlyMap<number, readonly number[]>;
  canMentionGroups: boolean;
}): Map<number, chat_mention_source> {
  const { authorId, members, targets } = input;
  if (!input.canMentionGroups && (targets.all || targets.tasks.length > 0))
    throw new ChatRuleError(
      'CHAT_MENTION_FORBIDDEN',
      "Seule l'équipe organisatrice peut mentionner une mission ou tout le salon.",
    );
  const unknownUser = targets.users.find((id) => !members.has(id));
  if (unknownUser !== undefined)
    throw new ChatRuleError(
      'CHAT_MENTION_INVALID',
      "Un participant mentionné n'a pas accès à ce salon.",
    );
  const unknownTask = targets.tasks.find((id) => !input.taskAssignees.has(id));
  if (unknownTask !== undefined)
    throw new ChatRuleError(
      'CHAT_MENTION_INVALID',
      "Une mission mentionnée n'appartient pas à cet événement.",
    );
  const result = new Map<number, chat_mention_source>();
  const add = (id: number, source: chat_mention_source) => {
    if (id === authorId || !members.has(id) || result.has(id)) return;
    result.set(id, source);
  };
  targets.users.forEach((id) => add(id, 'user'));
  for (const taskId of targets.tasks)
    (input.taskAssignees.get(taskId) ?? []).forEach((id) => add(id, 'task'));
  if (targets.all) [...members.keys()].forEach((id) => add(id, 'all'));
  return result;
}

const DIGEST_PERIOD_MS: Record<chat_digest_frequency, number | null> = {
  never: null,
  hourly: H,
  daily: 24 * H,
  weekly: 7 * 24 * H,
};

/** Récapitulatif dû : fréquence active et période écoulée depuis le dernier envoi. */
export function digestDue(
  frequency: chat_digest_frequency,
  lastSentAt: Date | null,
  now: Date,
): boolean {
  const period = DIGEST_PERIOD_MS[frequency];
  if (period === null) return false;
  // Petite tolérance : un passage toutes les 10 min ne décale pas l'heure d'envoi
  return (
    !lastSentAt || now.getTime() - lastSentAt.getTime() >= period - 5 * MIN
  );
}

/**
 * Limiteur en mémoire par clé (compte × salon) : fenêtre glissante. Une instance backend ; au-delà,
 * à remplacer par un stockage partagé (reporté, documenté).
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly windows: { max: number; ms: number }[]) {}

  /** Vrai si l'action est admise (et la compte), faux si une limite est atteinte. */
  take(key: string, now = Date.now()): boolean {
    const longest = Math.max(...this.windows.map((w) => w.ms));
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < longest);
    for (const w of this.windows)
      if (list.filter((t) => now - t < w.ms).length >= w.max) {
        this.hits.set(key, list);
        return false;
      }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) this.prune(now, longest);
    return true;
  }

  private prune(now: number, longest: number) {
    for (const [k, list] of this.hits)
      if (!list.some((t) => now - t < longest)) this.hits.delete(k);
  }
}

/** Extrait court sans contenu confidentiel (aperçu de réponse dans le salon seulement). */
export function excerpt(body: string | null, max = 120): string | null {
  if (body === null) return null;
  const flat = body.replace(/\s+/g, ' ').trim();
  const chars = [...flat];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat;
}
