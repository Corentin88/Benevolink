import type { BadgeFamily, BadgeTier, ReportReason } from "../../interfaces/Engagement";
import type { ITaskPreset } from "./TaskPreset.api";
import { api } from "../utils/axios-client";

/** Les 404 (dossier, badge… disparu) s'affichent dans l'écran, sans redirection. */
const LOCAL = { skipNotFoundRedirect: true } as const;

// ── Contrats (lot 6d.4) ──────────────────────────────────────────────────────────────────

export type ReportStatus = "open" | "rejected" | "upheld";
export interface Person {
  id: number;
  name: string;
}

export interface AdminReport {
  id: number;
  reviewId: number;
  responseId: number | null;
  reporterId: number | null;
  reason: ReportReason;
  explanation: string | null;
  status: ReportStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  review: {
    direction: "volunteer_review" | "organization_review";
    status: string;
    event: { id: number; name: string | null };
    organization: { id: number; name: string } | null;
  };
}

export interface AdminReviewFile {
  id: number;
  direction: "volunteer_review" | "organization_review";
  status: "pending" | "published" | "hidden" | "invalidated";
  author: Person | null;
  volunteer: Person | null;
  event: { id: number; name: string | null };
  organization: { id: number; name: string } | null;
  window: { id: number; eligible: boolean; openedAt: string; deadlineAt: string; revealedAt: string | null };
  criteria: Record<string, number>;
  comment: string | null;
  version: number;
  submittedAt: string;
  publishedAt: string | null;
  hiddenAt: string | null;
  revisions: { author: Person | null; criteria: Record<string, number>; comment: string | null; createdAt: string }[];
  response: {
    id: number;
    author: Person | null;
    body: string;
    hiddenAt: string | null;
    createdAt: string;
    updatedAt: string;
    revisions: { author: Person | null; body: string; createdAt: string }[];
  } | null;
  reports: {
    id: number;
    responseId: number | null;
    reporter: Person | null;
    reason: ReportReason;
    explanation: string | null;
    status: ReportStatus;
    decidedBy: Person | null;
    decisionNote: string | null;
    decidedAt: string | null;
    createdAt: string;
  }[];
  moderation: {
    id: number;
    responseId: number | null;
    reportId: number | null;
    action: string;
    reason: string;
    actor: Person | null;
    createdAt: string;
  }[];
}

export interface AdminHistoryEntry {
  id: number;
  action: string;
  details: unknown;
  actor: Person | null;
  createdAt: string;
}

export interface AdminBadge {
  id: number;
  code: string;
  beneficiary: "volunteer" | "organization";
  family: BadgeFamily;
  criterion: string;
  refKey: string | null;
  refLabel: string | null;
  name: string;
  displayName: string;
  description: string;
  icon: string;
  threshold: number;
  tier: BadgeTier | null;
  status: "active" | "archived";
  version: number;
  createdAt: string;
  archivedAt: string | null;
  pendingReconciliation: boolean;
  awards: number;
}

export interface AdminBadgePage {
  items: AdminBadge[];
  total: number;
  page: number;
  pageCount: number;
}

export interface ReputationSettings {
  karma: Record<string, number>;
  families: Record<BadgeFamily, { beneficiary: "volunteer" | "organization"; criteria: string[]; ref: "category" | "domain" | null }>;
  icons: string[];
  tiers: { tier: BadgeTier; label: string }[];
}

export interface BadgePayload {
  family: BadgeFamily;
  criterion: string;
  refKey?: string;
  threshold: number;
  tier?: BadgeTier;
  name: string;
  description: string;
  icon: string;
  replacesId?: number;
  replacesVersion?: number;
}

export interface AdminCategory {
  name: string;
  label: string | null;
  displayName: string;
  version: number;
  archived_at: string | null;
  usage: { tasks: number; presets: number; skills: number; facts: number; badges: number };
  deletable: boolean;
}

export interface PresetPayload {
  name: string;
  description?: string;
  type: "before" | "during" | "after";
  status: "in_progress";
  number_of_volunteer: number;
  category?: string;
  skills?: string[];
}

// ── Appels ──────────────────────────────────────────────────────────────────────────────

export class AdminReputationApi {
  static async reportSummary(): Promise<{ open: number; reviews: number; responses: number }> {
    return (await api.get("admin/review-reports/summary", LOCAL)).data;
  }

  static async reports(params: {
    status?: ReportStatus | "all";
    target?: "review" | "response";
    cursor?: number;
    limit?: number;
  }): Promise<{ items: AdminReport[]; nextCursor: number | null }> {
    return (await api.get("admin/review-reports", { ...LOCAL, params })).data;
  }

  static async reviewFile(id: number): Promise<AdminReviewFile> {
    return (await api.get(`admin/reviews/${id}`, LOCAL)).data;
  }

  static async decide(reportId: number, payload: { decision: "reject" | "uphold"; note: string }) {
    return (await api.post(`admin/review-reports/${reportId}/decision`, payload, LOCAL)).data;
  }

  static async moderate(
    target: { reviewId: number } | { responseId: number },
    payload: { action: "hide" | "restore"; reason: string },
  ) {
    const url =
      "reviewId" in target ? `admin/reviews/${target.reviewId}/moderation` : `admin/review-responses/${target.responseId}/moderation`;
    return (await api.post(url, payload, LOCAL)).data;
  }

  static async settings(): Promise<ReputationSettings> {
    return (await api.get("admin/reputation/settings", LOCAL)).data;
  }

  static async badges(params: {
    q?: string;
    beneficiary?: string;
    family?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<AdminBadgePage> {
    return (await api.get("admin/badges", { ...LOCAL, params })).data;
  }

  static async badge(id: number): Promise<AdminBadge & { history: AdminHistoryEntry[] }> {
    return (await api.get(`admin/badges/${id}`, LOCAL)).data;
  }

  static async createBadge(payload: BadgePayload): Promise<AdminBadge> {
    return (await api.post("admin/badges", payload, LOCAL)).data;
  }

  static async updateBadge(id: number, payload: { name: string; description: string; icon: string; version: number }) {
    return (await api.patch(`admin/badges/${id}`, payload, LOCAL)).data;
  }

  static async setBadgeStatus(id: number, action: "archive" | "reactivate", version: number) {
    return (await api.post(`admin/badges/${id}/${action}`, { version }, LOCAL)).data;
  }

  static async categories(): Promise<AdminCategory[]> {
    return (await api.get("admin/skill_categories", LOCAL)).data;
  }

  static async categoryHistory(name: string): Promise<AdminHistoryEntry[]> {
    return (await api.get(`admin/skill_categories/${encodeURIComponent(name)}/history`, LOCAL)).data;
  }

  static async createCategory(payload: { name: string; label?: string }) {
    return (await api.post("admin/create-skill_category", payload, LOCAL)).data;
  }

  static async updateCategory(name: string, payload: { label?: string | null; archived?: boolean; version: number }) {
    return (await api.patch(`admin/update-skill_category/${encodeURIComponent(name)}`, payload, LOCAL)).data;
  }

  static async deleteCategory(name: string) {
    return (await api.delete(`admin/delete-skill_category/${encodeURIComponent(name)}`, LOCAL)).data;
  }

  static async presets(): Promise<ITaskPreset[]> {
    return (await api.get("task-preset/admin/task-presets", LOCAL)).data;
  }

  static async presetHistory(id: number): Promise<AdminHistoryEntry[]> {
    return (await api.get(`task-preset/admin/task-presets/${id}/history`, LOCAL)).data;
  }

  static async createPreset(payload: PresetPayload) {
    return (await api.post("task-preset/admin/create-TaskPreset", payload, LOCAL)).data;
  }

  static async updatePreset(
    id: number,
    payload: Omit<Partial<PresetPayload>, "category"> & { category?: string | null; archived?: boolean; version: number },
  ) {
    return (await api.patch(`task-preset/admin/update-TaskPreset/${id}`, payload, LOCAL)).data;
  }

  static async deletePreset(id: number) {
    return (await api.delete(`task-preset/admin/delete-TaskPreset/${id}`, LOCAL)).data;
  }
}
