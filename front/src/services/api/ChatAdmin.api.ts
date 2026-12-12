import type {
  AccountSuspension,
  AdminDecisionInput,
  AdminReport,
  AdminReportPage,
} from "../../interfaces/Chat";
import { unwrapBlobError } from "../utils/api-error";
import { api } from "../utils/axios-client";

/** Les 404 (dossier disparu) s'affichent dans l'écran, sans redirection. */
const LOCAL = { skipNotFoundRedirect: true } as const;

export type AdminReportFilter = "open" | "upheld" | "rejected" | "all";

/** Administration des signalements du chat (lot 7i) et suspension de compte. */
export class ChatAdminApi {
  static async summary(): Promise<{ open: number }> {
    const { data } = await api.get("admin/chat-reports/summary", LOCAL);
    return data;
  }
  static async reports(params: { status: AdminReportFilter; page: number; pageSize: number }): Promise<AdminReportPage> {
    const { data } = await api.get("admin/chat-reports", { params, ...LOCAL });
    return data;
  }
  /** Consultation journalisée côté serveur */
  static async report(id: number): Promise<AdminReport> {
    const { data } = await api.get(`admin/chat-reports/${id}`, LOCAL);
    return data;
  }
  static async decide(id: number, body: AdminDecisionInput): Promise<AdminReport> {
    const { data } = await api.post(`admin/chat-reports/${id}/decision`, body, LOCAL);
    return data;
  }
  /** Preuve téléchargée avec la session (fetch authentifié) ; jamais d'URL publique. */
  static async evidenceContent(reportId: number, evidenceId: number): Promise<Blob> {
    const { data } = await api
      .get<Blob>(`admin/chat-reports/${reportId}/evidence/${evidenceId}/content`, { responseType: "blob", ...LOCAL })
      .catch(unwrapBlobError);
    return data;
  }
  static async downloadEvidence(reportId: number, evidenceId: number, name: string): Promise<void> {
    const blob = await ChatAdminApi.evidenceContent(reportId, evidenceId);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  static async suspension(userId: number): Promise<AccountSuspension> {
    const { data } = await api.get(`admin/accounts/${userId}/suspension`, LOCAL);
    return data;
  }
  static async liftSuspension(userId: number, reason: string): Promise<{ userId: number; suspended: false }> {
    const { data } = await api.post(`admin/accounts/${userId}/suspension/lift`, { reason }, LOCAL);
    return data;
  }
}
