import { BrowserRouter, Navigate, Route, Routes } from "react-router";

import HomePage from "./pages/HomePage";
import EventDetailPage from "./pages/events/EventDetailPage";
import Login from "./pages/Login";
import ChooseSignup from "./pages/ChooseSignUp";
import SignUp from "./pages/SignUp";
import NotFoundPage from "./pages/base/NotFoundPage";

import ProfilClub from "./pages/ProfileClub";
import EventFormPage from "./pages/events/EventFormPage";
import MyNotificationsPage from "./pages/notifications/MyNotificationsPage";
import MyEventsPage from "./pages/events/MyEventsPage";
import EventTasksPage from "./pages/events/EventTasksPage";
import MyReconfirmationsPage from "./pages/events/MyReconfirmationsPage";
import MyApplicationsPage from "./pages/applications/MyApplicationsPage";
import EventApplicationsPage from "./pages/applications/EventApplicationsPage";
import EventAttendancePage from "./pages/attendance/EventAttendancePage";
import CreateClub from "./pages/CreateClubPage";
import ClubList from "./pages/ClubList";
import ClubManagePage from "./pages/ClubManagePage";
import InvitationsPage from "./pages/InvitationsPage";

import ProfileMain from "./pages/profileVolunteer/ProfileMain";
import ProfileSkills from "./pages/profileVolunteer/ProfileSkills";
import ProfileHistory from "./pages/profileVolunteer/ProfileHistory";
import ProfileLayout from "./pages/profileVolunteer/ProfileLayout";
import CreateProfilVolunteer from "./pages/CreateProfilVolunteer";

import GeoCodingLocation from "./pages/geoLocalisation/GeoCodingLocation";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import PrivateRoute from "./services/utils/PrivatesRoute";
import VolunteerDashboardPage from "./pages/dashboard/VolunteerDashboardPage";
import AccessibilityPage from "./pages/AccessibilityPage";
import NotificationsPage from "./pages/NotificationPage";
import FeedbackPage from "./pages/feedbackOrganisator/FeedbackPage";
import ConditionsPage from "./pages/ConditionsPage";
import AppLayout from "./layouts/AppLayout";
import AdminLayout from "./layouts/AdminLayout";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminClubsPage from "./pages/admin/AdminClubsPage";
import UsersPage from "./pages/admin/components/users/UsersPage";
import DomainsPage from "./pages/admin/components/domains/DomainsPage";
import SkillsAdminPage from "./pages/admin/components/skills/SkillsAdminPage";
import VerifyEmailPage from "./pages/auth/VerifyEmailPage";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./pages/auth/ResetPasswordPage";
import ConfirmEmailChangePage from "./pages/auth/ConfirmEmailChangePage";
import SettingsPage from "./pages/account/SettingsPage";
import OrganizerRoute from "./services/utils/OrganizerRoute";
import EngagementLayout from "./pages/engagement/EngagementLayout";
import EngagementOverviewPage from "./pages/engagement/EngagementOverviewPage";
import MyBadgesPage from "./pages/engagement/MyBadgesPage";
import KarmaHistoryPage from "./pages/engagement/KarmaHistoryPage";
import MyReviewsPage from "./pages/engagement/MyReviewsPage";
import ReviewModerationPage from "./pages/admin/reputation/ReviewModerationPage";
import BadgesAdminPage from "./pages/admin/reputation/BadgesAdminPage";
import MissionCategoriesAdminPage from "./pages/admin/reputation/MissionCategoriesAdminPage";
import TaskPresetsAdminPage from "./pages/admin/reputation/TaskPresetsAdminPage";
import ClubReputationLayout from "./pages/club-reputation/ClubReputationLayout";
import ClubReputationOverviewPage from "./pages/club-reputation/ClubReputationOverviewPage";
import ClubBadgesPage from "./pages/club-reputation/ClubBadgesPage";
import ClubKarmaPage from "./pages/club-reputation/ClubKarmaPage";
import ClubReviewsPage from "./pages/club-reputation/ClubReviewsPage";
import ChatPage from "./pages/chat/ChatPage";
import ModerationPage from "./pages/moderation/ModerationPage";
import ChatReportsAdminPage from "./pages/admin/chat/ChatReportsAdminPage";
import EventCapabilityGuard from "./components/events/EventCapabilityGuard";
import SearchPage from "./pages/discovery/SearchPage";
import MySearchesPage from "./pages/discovery/MySearchesPage";
import MyFavoritesPage from "./pages/favorites/MyFavoritesPage";
import MyEngagementsPage from "./pages/engagements/MyEngagementsPage";

const queryClient = new QueryClient();
const App = () => {
  return (
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>

          <Routes>
            {/* Administration : layout dédié (menu latéral + déconnexion) */}
            <Route element={<PrivateRoute allowedRoles={["admin"]} />}>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="users" element={<UsersPage />} />
                <Route path="associations" element={<AdminClubsPage />} />
                <Route path="domains" element={<DomainsPage />} />
                <Route path="skills" element={<SkillsAdminPage />} />
                <Route path="moderation" element={<ReviewModerationPage />} />
                <Route path="badges" element={<BadgesAdminPage />} />
                <Route path="categories" element={<MissionCategoriesAdminPage />} />
                <Route path="modeles" element={<TaskPresetsAdminPage />} />
                <Route path="signalements-chat" element={<ChatReportsAdminPage />} />
              </Route>
            </Route>

            <Route element={<AppLayout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/login" element={<Login />} />
              <Route path="/choose-signup" element={<ChooseSignup />} />
              <Route path="/auth/signup" element={<SignUp />} />
              <Route path="/club/:id" element={<ProfilClub />} />
              <Route path="/geo-localisation" element={<GeoCodingLocation />} />
              <Route path="/event/:id" element={<EventDetailPage />} />
              {/* Lot 8 : recherche publique (liste, carte, combinée) */}
              <Route path="/recherche" element={<SearchPage />} />
              <Route path="/conditions" element={<ConditionsPage />} />
              {/* Accessibilité : démarche, réglages d'affichage (visiteurs compris), signalement */}
              <Route path="/accessibilite" element={<AccessibilityPage />} />
              <Route path="/verifier-email" element={<VerifyEmailPage />} />
              <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
              <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />

              <Route path="/confirmer-email" element={<ConfirmEmailChangePage />} />

              {/* Tout compte connecté (bénévole, membre d'association ou admin) : un seul compte
                  pour toutes les activités. Les droits réels sont vérifiés par l'API. */}
              <Route element={<PrivateRoute />}>
                <Route path="/mes-associations" element={<ClubList />} />
                <Route
                  path="/club/list/:organisatorId"
                  element={<Navigate to="/mes-associations" replace />}
                />
                {/* Tout compte peut créer une association (adresse vérifiée exigée par l'API) */}
                <Route path="/club/create" element={<CreateClub />} />
                <Route path="/club/:id/edit" element={<CreateClub />} />
                <Route path="/club/:id/gestion" element={<ClubManagePage />} />
                {/* Réputation et récompenses d'une association (équipe ; droits vérifiés par l'API) */}
                <Route path="/club/:id/gestion/reputation" element={<ClubReputationLayout />}>
                  <Route index element={<ClubReputationOverviewPage />} />
                  <Route path="badges" element={<ClubBadgesPage />} />
                  <Route path="karma" element={<ClubKarmaPage />} />
                  <Route path="avis" element={<ClubReviewsPage />} />
                </Route>
                <Route path="/invitations" element={<InvitationsPage />} />
                <Route path="/parametres" element={<SettingsPage />} />
                {/* Bénévole : réponses aux changements d'horaires de ses missions */}
                <Route path="/mes-reconfirmations" element={<MyReconfirmationsPage />} />
                <Route path="/mes-candidatures" element={<MyApplicationsPage />} />
                {/* Lot 8 : favoris, recherches enregistrées, calendrier des engagements */}
                <Route path="/mes-favoris" element={<MyFavoritesPage />} />
                <Route path="/mes-recherches" element={<MySearchesPage />} />
                <Route path="/mes-engagements" element={<MyEngagementsPage />} />
                <Route path="/mes-notifications" element={<MyNotificationsPage />} />
                {/* Conversations des événements : droits d'accès revérifiés par l'API à chaque appel */}
                <Route path="/mes-conversations/:roomId?" element={<ChatPage />} />
                {/* Décisions de modération du compte et signalements déposés (sans accès au salon requis) */}
                <Route path="/moderation" element={<ModerationPage />} />
                {/* Tableau de bord du bénévole (recette UX 3) */}
                <Route path="/mon-espace" element={<VolunteerDashboardPage />} />
                <Route path="/mon-engagement" element={<EngagementLayout />}>
                  <Route index element={<EngagementOverviewPage />} />
                  <Route path="badges" element={<MyBadgesPage />} />
                  <Route path="karma" element={<KarmaHistoryPage />} />
                  <Route path="evaluations" element={<MyReviewsPage />} />
                </Route>

                <Route
                  path="/profile-benevole/create"
                  element={<CreateProfilVolunteer />}
                />
                <Route path="/profile-benevole" element={<ProfileLayout />}>
                  <Route index element={<ProfileMain />} />
                  <Route path="ProfileMain" element={<ProfileMain />} />
                  <Route path="ProfileSkills" element={<ProfileSkills />} />
                  <Route path="ProfileHistory" element={<ProfileHistory />} />
                </Route>

                {/* Espace organisateur : propriétaire ou gestionnaire d'une association, ou admin */}
                <Route element={<OrganizerRoute />}>
                  <Route path="/mes-evenements" element={<MyEventsPage />} />
                  <Route path="/event/create" element={<EventFormPage />} />
                  <Route path="/event/:id/edit" element={<EventFormPage />} />
                  <Route path="/event/:id/taches" element={<EventTasksPage />} />
                  {/* Gardes par capacité (7j) : aucune requête de gestion sans la capacité ; l'API reste l'autorité */}
                  <Route element={<EventCapabilityGuard capability="applications" />}>
                    <Route path="/event/:id/candidatures" element={<EventApplicationsPage />} />
                  </Route>
                  <Route element={<EventCapabilityGuard capability="attendance" />}>
                    <Route path="/event/:id/presences" element={<EventAttendancePage />} />
                  </Route>
                  <Route path="/notifications" element={<NotificationsPage />} />
                  <Route path="/feedback/:eventId" element={<FeedbackPage />} />
                </Route>
              </Route>

            </Route>

            {/* 404 : même layout, sans bandeau de vérification d'e-mail (rendu de la page inchangé) */}
            <Route element={<AppLayout hideEmailBanner />}>
              <Route path="/404" element={<NotFoundPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
      </QueryClientProvider>
    </BrowserRouter>
  );
};

export default App;
