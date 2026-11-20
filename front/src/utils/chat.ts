// Règles d'affichage et de saisie du chat événementiel (lot 7).
// Aucune règle de droits ici : le serveur reste l'autorité, on ne fait que libeller, découper et
// fusionner. Module sans import d'exécution (testé par `npm run test:unit`).
import type {
  ChatMessage,
  ChatRole,
  ChatRoomState,
  MentionTargets,
  PresenceStatus,
  PublicIdentity,
} from "../interfaces/Chat";

export const ROLE_LABELS: Record<ChatRole, string> = {
  principal: "Organisateur principal",
  co_organizer: "Co-organisateur",
  manager: "Équipe de l'association",
  volunteer: "Bénévole",
};

export const roleLabel = (role: ChatRole | null | undefined): string => (role ? ROLE_LABELS[role] : "Participant");

/** Rôle de l'équipe (tout sauf bénévole) : voit le suivi des lectures d'une annonce. */
export const isTeamRole = (role: ChatRole | null | undefined): boolean => !!role && role !== "volunteer";

export const PRESENCE_LABELS: Record<PresenceStatus, string> = {
  online: "En ligne",
  away: "Absent",
  offline: "Hors ligne",
};

export const ROOM_STATE_LABELS: Record<ChatRoomState, string> = {
  team_only: "Brouillon – équipe seule",
  open: "En cours",
  read_only: "Lecture seule",
  expired: "Conversation indisponible",
};

/** Émojis proposés dans le sélecteur du composeur (liste fixe, jamais issue du serveur). */
export const EMOJI_CHOICES = [
  "😀", "😄", "😊", "😉", "😍", "🥰", "😂", "🤣", "😅", "🙂",
  "🙏", "👍", "👏", "🙌", "💪", "👋", "🤝", "👌", "✅", "❌",
  "❤️", "🎉", "🌟", "🔥", "👀", "🤔", "😢", "😮", "☀️", "🌧️",
  "📍", "🕒", "📅", "🚗", "🥪", "☕",
] as const;

// ── Identité ──

export function displayName(identity: Pick<PublicIdentity, "firstName" | "lastInitial"> | null | undefined): string {
  if (!identity) return "Compte supprimé";
  const first = identity.firstName?.trim();
  if (!first) return "Membre";
  const initial = identity.lastInitial?.trim();
  return initial ? `${first} ${initial.replace(/\.$/, "")}.` : first;
}

export function initialsOf(identity: Pick<PublicIdentity, "firstName" | "lastInitial"> | null | undefined): string {
  if (!identity) return "?";
  const a = identity.firstName?.trim().charAt(0) ?? "";
  const b = identity.lastInitial?.trim().charAt(0) ?? "";
  return (a + b).toUpperCase() || "?";
}

/** « Nouveau bénévole » seulement pour 0 événement réalisé (neutre, jamais dévalorisant). */
export const experienceLabel = (realizedEvents: number): string =>
  realizedEvents <= 0 ? "Nouveau bénévole" : `${realizedEvents} événement${realizedEvents > 1 ? "s" : ""} réalisé${realizedEvents > 1 ? "s" : ""}`;

// ── Découpage du texte (jamais de HTML) ──

export type TextSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string }
  | { type: "mention"; value: string };

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}»”]+$/;

/** Découpe un texte en texte brut et liens http(s). Ponctuation finale exclue du lien. */
export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    let url = match[0];
    const trailing = url.match(TRAILING_PUNCTUATION)?.[0] ?? "";
    if (trailing) url = url.slice(0, url.length - trailing.length);
    if (!/^https?:\/\/[^\s/?#]+/i.test(url)) continue;
    if (start > last) segments.push({ type: "text", value: text.slice(last, start) });
    segments.push({ type: "link", value: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) segments.push({ type: "text", value: text.slice(last) });
  return segments;
}

export const mentionLabelOfUser = (user: { firstName: string | null; lastInitial: string | null }): string =>
  `@${displayName(user)}`;
export const mentionLabelOfTask = (name: string | null): string => `@${name ?? "Mission"}`;
export const MENTION_ALL_LABEL = "@Tous";

/** Libellés (`@Prénom I.`, `@Mission`, `@Tous`) des mentions enregistrées sur un message. */
export function mentionTokens(mentions: ChatMessage["mentions"] | undefined): string[] {
  if (!mentions) return [];
  const tokens = [
    ...mentions.users.map(mentionLabelOfUser),
    ...mentions.tasks.map((task) => mentionLabelOfTask(task.name)),
    ...(mentions.all ? [MENTION_ALL_LABEL] : []),
  ];
  return [...new Set(tokens)].sort((a, b) => b.length - a.length);
}

function splitMentionsIn(text: string, tokens: string[]): TextSegment[] {
  if (tokens.length === 0 || !text.includes("@")) return [{ type: "text", value: text }];
  const segments: TextSegment[] = [];
  let buffer = "";
  let index = 0;
  while (index < text.length) {
    const token = text[index] === "@" ? tokens.find((candidate) => text.startsWith(candidate, index)) : undefined;
    if (token) {
      if (buffer) segments.push({ type: "text", value: buffer });
      buffer = "";
      segments.push({ type: "mention", value: token });
      index += token.length;
    } else {
      buffer += text[index];
      index += 1;
    }
  }
  if (buffer) segments.push({ type: "text", value: buffer });
  return segments;
}

/** Liens puis mentions surlignées (d'après `message.mentions`), le reste en texte brut. */
export function richSegments(text: string, tokens: string[] = []): TextSegment[] {
  return splitLinks(text).flatMap((segment) => (segment.type === "text" ? splitMentionsIn(segment.value, tokens) : [segment]));
}

// ── Saisie des mentions ──

export interface SelectedMention {
  kind: "user" | "task" | "all";
  /** userId ou taskId (0 pour « Tous ») */
  id: number;
  /** Texte inséré, avec le « @ » */
  label: string;
}

export const EMPTY_MENTIONS: MentionTargets = { users: [], tasks: [], all: false };

/** Identifiants envoyés au serveur : seules les mentions dont le texte est encore présent. */
export function toMentionTargets(text: string, selected: SelectedMention[]): MentionTargets {
  const present = selected.filter((mention) => text.includes(mention.label));
  return {
    users: [...new Set(present.filter((m) => m.kind === "user").map((m) => m.id))],
    tasks: [...new Set(present.filter((m) => m.kind === "task").map((m) => m.id))],
    all: present.some((m) => m.kind === "all"),
  };
}

/** Mentions d'un message existant, pour reprendre les identifiants à la modification. */
export function selectedFromMessage(mentions: ChatMessage["mentions"]): SelectedMention[] {
  return [
    ...mentions.users.map((u): SelectedMention => ({ kind: "user", id: u.userId, label: mentionLabelOfUser(u) })),
    ...mentions.tasks.map((t): SelectedMention => ({ kind: "task", id: t.taskId, label: mentionLabelOfTask(t.name) })),
    ...(mentions.all ? [{ kind: "all", id: 0, label: MENTION_ALL_LABEL } as SelectedMention] : []),
  ];
}

export const hasMentions = (targets: MentionTargets): boolean =>
  targets.users.length > 0 || targets.tasks.length > 0 || targets.all;

/** Requête de mention en cours à la position du curseur (« @ » en début de mot), sinon null. */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf("@");
  if (start < 0) return null;
  if (start > 0 && !/\s/.test(before[start - 1])) return null;
  const query = before.slice(start + 1);
  if (query.length > 30 || /[\n@]/.test(query)) return null;
  return { start, query };
}

export function insertMention(
  text: string,
  caret: number,
  start: number,
  label: string,
): { text: string; caret: number } {
  const next = `${text.slice(0, start)}${label} ${text.slice(caret)}`;
  return { text: next, caret: start + label.length + 1 };
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function filterByQuery<T>(items: T[], query: string, labelOf: (item: T) => string, limit = 6): T[] {
  const needle = fold(query.trim());
  return items.filter((item) => !needle || fold(labelOf(item)).includes(needle)).slice(0, limit);
}

// ── Fusion des messages ──

/**
 * Message reçu (REST ou temps réel) : `mine` déduit de l'auteur quand le serveur ne le précise pas
 * (les diffusions sont identiques pour tous les abonnés).
 */
export function normalizeIncoming(message: ChatMessage, userId: number | null | undefined): ChatMessage {
  return message.mine === undefined && userId != null
    ? { ...message, mine: message.authorId === userId }
    : message;
}

/**
 * Fusionne des messages dans la liste connue : dédoublonnage par `id`, tri croissant, jamais de
 * retour en arrière (version plus ancienne ignorée), valeurs propres au compte (`ackedByMe`,
 * `mine`) conservées quand la diffusion ne les porte pas.
 */
export function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<number, ChatMessage>(existing.map((message) => [message.id, message]));
  for (const message of incoming) {
    const known = byId.get(message.id);
    if (!known) {
      byId.set(message.id, message);
      continue;
    }
    if (message.version < known.version) continue;
    byId.set(message.id, {
      ...known,
      ...message,
      ackedByMe: message.ackedByMe ?? known.ackedByMe,
      mine: message.mine ?? known.mine,
      ackCount: message.ackCount ?? known.ackCount,
    });
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

export interface PendingMessage {
  /** Généré UNE fois par message saisi, réutilisé pour tout renvoi */
  clientId: string;
  body: string;
  replyToId?: number;
  mentions: MentionTargets;
  /** Fichiers déjà téléversés (lot 7g) */
  attachmentIds?: number[];
  status: "sending" | "failed";
  error?: string;
  createdAt: string;
}

/** Retire les messages en attente confirmés par le serveur (même `clientId`). */
export function dropConfirmed(pending: PendingMessage[], messages: ChatMessage[]): PendingMessage[] {
  const confirmed = new Set(messages.map((message) => message.clientId).filter((id): id is string => !!id));
  return confirmed.size === 0 ? pending : pending.filter((item) => !confirmed.has(item.clientId));
}

/**
 * Premier message non lu (après `lastReadMessageId`, hors messages du compte) : le séparateur
 * « Nouveaux messages » se place juste avant. Calculé une seule fois à l'arrivée.
 */
export function unreadSeparatorId(items: ChatMessage[], lastReadMessageId: number): number | null {
  const first = items.find((message) => message.id > lastReadMessageId && !message.mine && message.status !== "deleted");
  return first ? first.id : null;
}

// ── Droits d'affichage des actions (le serveur revérifie chacune) ──

interface WritePermissions {
  write: boolean;
}

export function canEditMessage(message: ChatMessage, permissions: WritePermissions, now = Date.now()): boolean {
  return (
    !!message.mine &&
    permissions.write &&
    message.status === "active" &&
    now < new Date(message.editableUntil).getTime()
  );
}

export function canDeleteMessage(message: ChatMessage, permissions: WritePermissions): boolean {
  return !!message.mine && permissions.write && message.status === "active";
}

export function hasReacted(message: ChatMessage, userId: number | null | undefined): (emoji: string) => boolean {
  return (emoji) => userId != null && !!message.reactions.find((r) => r.emoji === emoji)?.userIds.includes(userId);
}

// ── Saisie en cours ──

/** « Marie D. écrit… », « Marie D. et Paul L. écrivent… », « 3 personnes écrivent… » */
export function typingLabel(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} écrit…`;
  if (names.length === 2) return `${names[0]} et ${names[1]} écrivent…`;
  return `${names.length} personnes écrivent…`;
}

// ── Dates ──

export function dayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(date, now)) return "Aujourd'hui";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Hier";
  return date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export const timeLabel = (iso: string): string =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export const dateTimeLabel = (iso: string): string =>
  new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

export const badgeCount = (n: number): string => (n > 99 ? "99+" : String(n));

// ── Messages reçus pendant la lecture d'un ancien segment (lot 7j) ──

/**
 * Hors fenêtre finale, un nouveau message n'est pas inséré (le défilement ne bouge pas) : on retient
 * son identifiant pour le bandeau « N nouveaux messages ». Un message déjà affiché, déjà compté ou
 * écrit par le compte n'est jamais compté.
 */
export function registerMissedMessages(
  missed: number[],
  incoming: ChatMessage[],
  knownIds: ReadonlySet<number>,
  hasMoreAfter: boolean,
): number[] {
  if (!hasMoreAfter) return missed;
  const next = new Set(missed);
  // Seuls les messages plus récents que la fenêtre affichée sont « nouveaux » (pas une modification d'un ancien)
  let newest = 0;
  knownIds.forEach((id) => {
    if (id > newest) newest = id;
  });
  for (const message of incoming) {
    if (message.id <= newest || knownIds.has(message.id) || message.mine || message.status !== "active") continue;
    next.add(message.id);
  }
  return next.size === missed.length ? missed : [...next].sort((a, b) => a - b);
}

/** Nombre affiché dans le bandeau : seulement tant que la fin de la conversation n'est pas chargée. */
export function missedMessageCount(missed: number[], knownIds: ReadonlySet<number>, hasMoreAfter: boolean): number {
  return hasMoreAfter ? missed.filter((id) => !knownIds.has(id)).length : 0;
}

export const missedMessagesLabel = (count: number): string =>
  count === 1 ? "1 nouveau message" : `${count} nouveaux messages`;

/** Déposant d'un fichier : prénom + initiale, « Compte supprimé » si le compte n'existe plus. */
export const uploaderName = (uploader: PublicIdentity | null | undefined): string => displayName(uploader ?? null);
