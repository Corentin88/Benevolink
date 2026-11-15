import { BrowserRouter, Navigate, Route, Routes } from "react-router";

import HomePage from "./pages/HomePage";
import EvenementPage from "./pages/EvenementPage";
import Login from "./pages/Login";
import ChooseSignup from "./pages/ChooseSignUp";
import SignUp from "./pages/SignUp";
import NotFoundPage from "./pages/base/NotFoundPage";

import ProfilClub from "./pages/ProfileClub";
import CreateEvenement from "./pages/CreateEvenement";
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
import NotificationsPage from "./pages/NotificationPage";
import FeedbackPage from "./pages/feedbackOrganisator/FeedbackPage";
import ConditionsPage from "./pages/ConditionsPage";
import AppLayout from "./layouts/AppLayout";
import AdminLayout from "./layouts/AdminLayout";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminClubsPage from "./pages/admin/AdminClubsPage";
import UsersPage from "./pages/admin/components/users/UsersPage";
import DomainsPage from "./pages/admin/components/domains/DomainsPage";
import VerifyEmailPage from "./pages/auth/VerifyEmailPage";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./pages/auth/ResetPasswordPage";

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
              </Route>
            </Route>

            <Route element={<AppLayout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/login" element={<Login />} />
              <Route path="/choose-signup" element={<ChooseSignup />} />
              <Route path="/auth/signup" element={<SignUp />} />
              <Route path="/club/:id" element={<ProfilClub />} />
              <Route path="/geo-localisation" element={<GeoCodingLocation />} />
              <Route path="/event/:id" element={<EvenementPage />} />
              <Route path="/conditions" element={<ConditionsPage />} />
              <Route path="/verifier-email" element={<VerifyEmailPage />} />
              <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
              <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />

              <Route
                element={
                  <PrivateRoute allowedRoles={["organisator", "admin"]} />
                }
              >
                <Route path="/club/create" element={<CreateClub />} />
                <Route path="/event/create" element={<CreateEvenement />} />
                <Route path="/event/:id/edit" element={<CreateEvenement />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/feedback/:eventId" element={<FeedbackPage />} />
              </Route>

              {/* Tout utilisateur connecté : un gestionnaire invité peut être bénévole.
                  Les droits réels (propriétaire / gestionnaire) sont vérifiés par l'API. */}
              <Route element={<PrivateRoute />}>
                <Route path="/mes-associations" element={<ClubList />} />
                <Route
                  path="/club/list/:organisatorId"
                  element={<Navigate to="/mes-associations" replace />}
                />
                <Route path="/club/:id/edit" element={<CreateClub />} />
                <Route path="/club/:id/gestion" element={<ClubManagePage />} />
                <Route path="/invitations" element={<InvitationsPage />} />
              </Route>

              <Route element={<PrivateRoute allowedRoles={["volunteer"]} />}>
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
