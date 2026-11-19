import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AccountApi } from "../api/Account.api";
import type {
  AccountOverview,
  AdminSkill,
  ChangePasswordPayload,
  DeleteAccountPayload,
  DeletionPreview,
  SkillStatus,
  RequestEmailChangePayload,
  SkillLevelInput,
} from "../../interfaces/Account";
import { useAuthStore } from "../../store/auth.store";

export const ACCOUNT_QUERY_KEY = ["account"] as const;

/**
 * Compte connecté (activités, adresse en attente). Désactivé hors session.
 * À invalider après toute action qui change l'appartenance à une association.
 */
export function useAccount() {
  const accessToken = useAuthStore((state) => state.accessToken);
  return useQuery<AccountOverview>({
    queryKey: ACCOUNT_QUERY_KEY,
    queryFn: () => AccountApi.get(),
    enabled: !!accessToken,
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * Espace organisateur : membre d'une association, admin (qui peut tout gérer) ou délégué d'au moins
 * un événement (co-organisateur, principal délégué : droits limités à CET événement, vérifiés par l'API).
 */
export function useIsOrganizer(): boolean {
  const role = useAuthStore((state) => state.user?.role);
  const { data } = useAccount();
  return role === "admin" || !!data?.isOrganizer || !!data?.hasEventDelegation;
}

/** Membre d'une association (ou admin) : seul à pouvoir créer un événement. Aucun droit global pour un délégué. */
export function useIsOrganizationMember(): boolean {
  const role = useAuthStore((state) => state.user?.role);
  const { data } = useAccount();
  return role === "admin" || !!data?.isOrganizer;
}

/** Changement de mot de passe : la session courante reçoit un nouveau jeton. */
export function useChangePassword() {
  const setAccessToken = useAuthStore((state) => state.setAccessToken);
  return useMutation<{ accessToken: string }, Error, ChangePasswordPayload>({
    mutationFn: (body) => AccountApi.changePassword(body),
    onSuccess: ({ accessToken }) => setAccessToken(accessToken),
  });
}

export function useRequestEmailChange() {
  const queryClient = useQueryClient();
  return useMutation<{ pendingMail: string }, Error, RequestEmailChangePayload>({
    mutationFn: (body) => AccountApi.requestEmailChange(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY }),
  });
}

export function useCancelEmailChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => AccountApi.cancelEmailChange(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY }),
  });
}

/** Confirmation via le lien e-mail (route publique) ; l'adresse confirmée est vérifiée. */
export function useConfirmEmailChange() {
  const queryClient = useQueryClient();
  const setEmailVerified = useAuthStore((state) => state.setEmailVerified);
  return useMutation<{ mail: string }, Error, string>({
    mutationFn: (token) => AccountApi.confirmEmailChange(token),
    onSuccess: () => {
      setEmailVerified(true);
      queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY });
    },
  });
}

export function useMySkills() {
  return useQuery({ queryKey: ["profil", "skills"], queryFn: () => AccountApi.getMySkills() });
}

export function useReplaceMySkills() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (skills: SkillLevelInput[]) => AccountApi.replaceMySkills(skills),
    onSuccess: (skills) => queryClient.setQueryData(["profil", "skills"], skills),
  });
}

export function useMyDomains() {
  return useQuery({ queryKey: ["profil", "domains"], queryFn: () => AccountApi.getMyDomains() });
}

export function useReplaceMyDomains() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domains: string[]) => AccountApi.replaceMyDomains(domains),
    onSuccess: (domains) => queryClient.setQueryData(["profil", "domains"], domains),
  });
}

export function useMyMissions() {
  return useQuery({ queryKey: ["profil", "missions"], queryFn: () => AccountApi.getMyMissions() });
}

// ── Suppression du compte ──
export function useDeletionPreview(enabled = true) {
  return useQuery<DeletionPreview>({
    queryKey: ["account", "deletion"],
    queryFn: () => AccountApi.deletionPreview(),
    enabled,
    retry: false,
  });
}

/** Après suppression : session locale vidée, retour à l'accueil (comme une déconnexion). */
export function useDeleteAccount() {
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DeleteAccountPayload) => AccountApi.deleteAccount(body),
    onSuccess: () => {
      clearAuth();
      queryClient.clear();
    },
  });
}

// ── Administration du catalogue de compétences ──
const ADMIN_SKILLS_KEY = ["admin", "skills"] as const;

export function useAdminSkills(status?: SkillStatus) {
  return useQuery<AdminSkill[]>({
    queryKey: [...ADMIN_SKILLS_KEY, status ?? "all"],
    queryFn: () => AccountApi.adminSkills(status),
  });
}

function useInvalidateAdminSkills() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ADMIN_SKILLS_KEY });
    queryClient.invalidateQueries({ queryKey: ["skills"] });
  };
}

export function useAdminSetSkillStatus() {
  const invalidate = useInvalidateAdminSkills();
  return useMutation({
    mutationFn: ({ name, status }: { name: string; status: "approved" | "rejected" }) =>
      AccountApi.adminSetSkillStatus(name, status),
    onSuccess: invalidate,
  });
}

export function useAdminMergeSkill() {
  const invalidate = useInvalidateAdminSkills();
  return useMutation({
    mutationFn: ({ name, into }: { name: string; into: string }) => AccountApi.adminMergeSkill(name, into),
    onSuccess: invalidate,
  });
}

export function useAdminCreateSkill() {
  const invalidate = useInvalidateAdminSkills();
  return useMutation({
    mutationFn: (name: string) => AccountApi.adminCreateSkill(name),
    onSuccess: invalidate,
  });
}

export function useSkillSuggestions(q: string) {
  return useQuery({
    queryKey: ["skills", "search", q],
    queryFn: () => AccountApi.searchSkills(q),
    staleTime: 5 * 60_000,
  });
}