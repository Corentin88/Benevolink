/** Chat événementiel (lots 7a-7f) — contrat de l'API `back/src/chat`. */

export type ChatRoomState = "team_only" | "open" | "read_only" | "expired";
export type ChatRole = "principal" | "co_organizer" | "manager" | "volunteer";
export type PresenceStatus = "online" | "away" | "offline";
export type DigestFrequency = "never" | "hourly" | "daily" | "weekly";
export type RoomFilter = "all" | "unread" | "active" | "ended";

export const CHAT_REACTIONS = ["👍", "❤️", "😂", "🎉", "✅", "👀"] as const;
export const CHAT_BODY_MAX = 4000;
export const CHAT_TITLE_MAX = 160;
export const CHAT_PIN_MAX = 10;

export interface ChatPermissions {
  read: boolean;
  write: boolean;
  report: boolean;
  announce: boolean;
  pin: boolean;
  mentionGroups: boolean;
  moderate: boolean;
  manageCoOrganizers: boolean;
  transferPrincipal: boolean;
  viewParticipants: boolean;
  /** Lot 7h : exclusion de l'événement (organisateur principal seul, salon non expiré) */
  exclude?: boolean;
}

export interface ChatRoomSummary {
  id: number;
  eventId: number;
  event: { name: string | null; status: string; start: string | null; end: string | null };
  organization: { id: number; name: string } | null;
  state: ChatRoomState;
  effectiveEndAt: string | null;
  readOnlyAt: string | null;
  expiresAt: string | null;
  organizationActive: boolean;
  role: ChatRole | null;
  permissions: ChatPermissions;
  lastMessageAt?: string | null;
  unread: number;
  muted: boolean;
}

export interface ChatRoomDetail extends ChatRoomSummary {
  lastReadMessageId: number;
  pinnedCount: number;
}

export interface RoomPage {
  items: ChatRoomSummary[];
  nextCursor: number | null;
  total: number;
  totalUnread: number;
}

export interface PublicIdentity {
  userId: number;
  firstName: string | null;
  lastInitial: string | null;
  photo: string | null;
}

export interface MentionTargets {
  users: number[];
  tasks: number[];
  all: boolean;
}

export interface ChatMessage {
  id: number;
  roomId: number;
  clientId: string | null;
  kind: "message" | "announcement";
  /** removed = retiré par la modération (lot 7h) */
  status: "active" | "deleted" | "removed";
  title: string | null;
  body: string | null;
  /** null : compte supprimé */
  author: PublicIdentity | null;
  authorId: number | null;
  /** Rôle au moment de l'envoi (jamais recalculé) */
  authorRole: ChatRole;
  createdAt: string;
  editedAt: string | null;
  editableUntil: string;
  version: number;
  replyTo: { id: number; author: PublicIdentity | null; excerpt: string | null; available: boolean } | null;
  mentions: {
    users: { userId: number; firstName: string | null; lastInitial: string | null }[];
    tasks: { taskId: number; name: string | null }[];
    all: boolean;
  };
  reactions: { emoji: string; count: number; userIds: number[] }[];
  pinned: boolean;
  requiresAck: boolean;
  /** Absent dans les diffusions temps réel : conserver la valeur connue */
  ackedByMe?: boolean;
  /** Équipe habilitée seulement */
  ackCount?: number;
  attachmentCount: number;
  /** Pièces jointes (lot 7g) ; absent des anciennes diffusions : lire `?? []` */
  attachments?: ChatAttachment[];
  mine?: boolean;
  /** Lot 7h : le lecteur peut retirer ce message (équipe, hiérarchie respectée, message actif, pas le sien) */
  moderatable?: boolean;
}

// ── Pièces jointes (lot 7g) ──

export type ChatAttachmentKind = "image" | "pdf" | "document" | "spreadsheet" | "presentation" | "text";
export type ChatAttachmentStatus = "scanning" | "available" | "rejected" | "deleted";

export interface ChatAttachment {
  id: number;
  roomId: number;
  messageId: number | null;
  uploaderId: number | null;
  /** Lot 7h : déposant (null = compte supprimé) */
  uploader?: PublicIdentity | null;
  /** Lot 7h : le lecteur peut retirer ce fichier */
  moderatable?: boolean;
  name: string;
  extension: string;
  mime: string;
  kind: ChatAttachmentKind;
  size: number;
  width: number | null;
  height: number | null;
  status: ChatAttachmentStatus;
  rejectReason: string | null;
  previewable: boolean;
  createdAt: string;
}

/** Quotas en octets ; `formats` = extensions autorisées pour ce rôle (jpeg, png, webp, pdf, docx…). */
export interface ChatAttachmentQuota {
  role: "team" | "volunteer";
  canUpload: boolean;
  fileMax: number;
  filesPerMessage: number;
  perDay: number;
  perEvent: number;
  usedDay: number;
  usedEvent: number;
  eventTotal: number;
  eventUsed: number;
  formats: string[];
}

export interface AttachmentPage {
  items: ChatAttachment[];
  nextCursor: number | null;
}

export type AttachmentKindFilter = ChatAttachmentKind | "all";

export interface MessagePage {
  items: ChatMessage[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  lastReadMessageId: number;
}

export interface FeaturedBadge {
  code: string;
  name: string;
  refLabel: string | null;
  icon: string;
  tier: string | null;
  family: string;
}

export interface ChatParticipant extends PublicIdentity {
  role: ChatRole;
  missions: { taskId: number; name: string }[];
  karma: number;
  realizedEvents: number;
  badges: FeaturedBadge[];
  presence: PresenceStatus;
  /** Lot 7h : droits du lecteur sur CE participant */
  moderation?: { warn: boolean; exclude: boolean };
}

export interface ParticipantsResponse {
  participants: ChatParticipant[];
  tasks: { taskId: number; name: string; activeCount: number }[];
}

export interface AcksResponse {
  messageId: number;
  total: number;
  acknowledged: number;
  participants: (PublicIdentity & { role: ChatRole; ackedAt: string | null })[];
}

export interface ChatPreferences {
  hidePresence: boolean;
  mentionEmail: boolean;
  replyEmail: boolean;
  digest: DigestFrequency;
}

export interface FeaturedBadgesResponse {
  mode: "auto" | "custom";
  chosen: string[];
  displayed: FeaturedBadge[];
  max: number;
}

export interface CoOrganizersResponse {
  principal: PublicIdentity | null;
  canManage: boolean;
  canTransfer: boolean;
  coOrganizers: (PublicIdentity & { since: string })[];
  eligible?: (PublicIdentity & { kind: "member" | "volunteer" })[];
  history: {
    id: number;
    user: PublicIdentity | null;
    designatedBy: PublicIdentity | null;
    designatedAt: string;
    removedAt: string | null;
    removedBy: PublicIdentity | null;
    removalReason: string | null;
    automatic: boolean;
  }[];
}

export interface TransferHistory {
  principal: PublicIdentity | null;
  canTransfer: boolean;
  transfers: {
    id: number;
    from: PublicIdentity | null;
    to: PublicIdentity | null;
    status: "pending" | "accepted" | "declined" | "cancelled" | "superseded";
    createdAt: string;
    respondedAt: string | null;
  }[];
}

export interface PendingTransfer {
  id: number;
  eventId: number;
  eventName: string | null;
  from: PublicIdentity | null;
  createdAt: string;
}

/** Capacités événementielles renvoyées par `GET /event/:id` (`capabilities`). */
export type EventCapability =
  | "edit"
  | "tasks"
  | "applications"
  | "attendance"
  | "reviews"
  | "chat_lead"
  | "co_organizers"
  | "principal_transfer"
  | "exclusion";

// ── Modération, signalements, exclusions (lots 7h-7i) ──

export type ChatReportReason =
  | "harassment"
  | "discrimination"
  | "threat"
  | "spam"
  | "personal_data"
  | "inappropriate"
  | "abuse_of_power"
  | "other";
export type ChatReportTargetType = "message" | "attachment" | "announcement" | "behavior" | "moderation";
export type ChatReportStatus = "open" | "upheld" | "rejected";
export type ModerationKind =
  | "message_removed"
  | "attachment_removed"
  | "warning"
  | "exclusion"
  | "message_restored"
  | "attachment_restored"
  | "exclusion_lifted";

export interface ModerationAction {
  id: number;
  kind: ModerationKind;
  reason: string;
  createdAt: string;
  actor: PublicIdentity | null;
  actorRole: ChatRole | "admin";
  target: PublicIdentity | null;
  messageId: number | null;
  attachmentId: number | null;
}

export interface Exclusion {
  id: number;
  user: PublicIdentity | null;
  reason: string;
  createdAt: string;
  active: boolean;
  liftedAt: string | null;
}

export interface MyDecision {
  id: number;
  kind: ModerationKind;
  reason: string;
  createdAt: string;
  actorRole: ChatRole | "admin";
  event: { id: number; name: string | null };
  exclusionActive: boolean | null;
  contestable: boolean;
  contestReportId: number | null;
}

export interface MyReport {
  id: number;
  targetType: ChatReportTargetType;
  reason: ChatReportReason;
  route: "team" | "admin";
  status: ChatReportStatus;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  event: { id: number; name: string | null };
  canEscalate: boolean;
}

export interface TeamReport {
  id: number;
  targetType: ChatReportTargetType;
  reason: ChatReportReason;
  details: string | null;
  createdAt: string;
  status: ChatReportStatus;
  decidedAt: string | null;
  decisionNote: string | null;
  target: {
    user: PublicIdentity | null;
    userRole: ChatRole | null;
    message: { id: number; title: string | null; body: string | null; createdAt: string; available: boolean } | null;
    attachment: { id: number; name: string; available: boolean } | null;
  };
  canDecide: boolean;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: number | null;
}

export interface CreateReportInput {
  roomId: number;
  targetType: ChatReportTargetType;
  messageId?: number;
  attachmentId?: number;
  userId?: number;
  moderationId?: number;
  reason: ChatReportReason;
  details?: string;
  toAdmin?: boolean;
}

export type AdminRouteReason = "direct" | "grave" | "team_member" | "contest" | "team_escalated" | "unresolved";

export interface AdminReportRow {
  id: number;
  targetType: ChatReportTargetType;
  reason: ChatReportReason;
  status: ChatReportStatus;
  routeReason: AdminRouteReason;
  createdAt: string;
  decidedAt: string | null;
  event: { id: number; name: string | null };
}

export interface AdminEvidence {
  id: number;
  kind: "message" | "attachment";
  title: string | null;
  body: string | null;
  author: PublicIdentity | null;
  authorRole: ChatRole | null;
  createdAt: string;
  attachment: { name: string; mime: string; size: number } | null;
}

export interface AdminReport extends AdminReportRow {
  details: string | null;
  decisionNote: string | null;
  reporter: PublicIdentity | null;
  targetUser: (PublicIdentity & { role: ChatRole | null; suspended: boolean }) | null;
  evidence: AdminEvidence[];
  context: { id: number; author: PublicIdentity | null; authorRole: ChatRole; body: string | null; createdAt: string }[];
  moderation: {
    id: number;
    kind: ModerationKind;
    reason: string;
    createdAt: string;
    actorRole: ChatRole | "admin";
    actor: PublicIdentity | null;
  } | null;
  exclusion: { id: number; active: boolean } | null;
  actions: { remove: boolean; restore: boolean; warn: boolean; liftExclusion: boolean; suspend: boolean };
}

export interface AdminDecisionInput {
  decision: "upheld" | "rejected";
  note: string;
  remove?: boolean;
  restore?: boolean;
  warn?: boolean;
  liftExclusion?: boolean;
  suspend?: boolean;
}

export interface AdminReportPage {
  items: AdminReportRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AccountSuspension {
  suspended: boolean;
  since: string | null;
  reason: string | null;
}

export interface PdfPreview {
  url: string;
  expiresAt: string;
}
