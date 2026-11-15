import { Building2, Mail, Plus } from "lucide-react";
import { Link } from "react-router";
import ClubCard from "../components/ClubCard";
import PageHeader from "../components/Header";
import UiEmptyState from "../components/ui/EmptyState";
import LoadingState from "../components/ui/LoadingState";
import { buttonClasses } from "../components/ui/button.styles";
import { useMyClubs } from "../services/hooks/use-club.service";
import { useAuthStore } from "../store/auth.store";

/**
 * « Mes associations » : associations dont je suis propriétaire ou gestionnaire
 * (GET /club/mine). Route : /mes-associations.
 */
const ClubList = () => {
  const user = useAuthStore((state) => state.user);
  const { data: clubList = [], isLoading, isError } = useMyClubs();
  // Création réservée aux organisateurs et administrateurs (API POST /club/create)
  const canCreate = user?.role === "organisator" || user?.role === "admin";

  const count = clubList.length;
  const subtitle = isLoading
    ? "Les associations que vous possédez ou gérez"
    : `${count} association${count > 1 ? "s" : ""} · Les associations que vous possédez ou gérez`;

  return (
    <div className="min-h-full">
      <PageHeader
        title="Mes associations"
        subtitle={subtitle}
        maxWidth="max-w-7xl"
        backButton={{ fallbackTo: "/", label: "Retour" }}
        action={
          canCreate
            ? {
                label: "Créer une association",
                to: "/club/create",
                className: buttonClasses({
                  variant: "primary",
                  size: "lg",
                  className: "mt-3 sm:mt-0 shadow-card",
                }),
                icon: <Plus className="w-5 h-5" aria-hidden="true" />,
              }
            : undefined
        }
      />

      <section
        aria-label="Liste de mes associations"
        className="max-w-7xl mx-auto px-4 py-6 sm:px-6 lg:px-8"
      >
        {isLoading ? (
          <LoadingState label="Chargement de vos associations…" />
        ) : isError ? (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
            Impossible de charger vos associations. Rechargez la page ou réessayez plus tard.
          </p>
        ) : count === 0 ? (
          <div className="max-w-2xl mx-auto">
            {canCreate ? (
              <UiEmptyState
                icon={<Building2 className="w-8 h-8" />}
                title="Aucune association"
                description="Vous ne possédez ni ne gérez encore d'association."
                hint="Pour créer des événements, vous devez d'abord créer une association."
                action={{
                  label: "Créer ma première association",
                  to: "/club/create",
                  icon: <Plus className="w-5 h-5" aria-hidden="true" />,
                }}
              />
            ) : (
              <UiEmptyState
                icon={<Building2 className="w-8 h-8" />}
                title="Aucune association"
                description="Vous ne gérez aucune association. Si une association vous a invité, acceptez son invitation pour la rejoindre."
                action={{
                  label: "Voir mes invitations",
                  to: "/invitations",
                  icon: <Mail className="w-5 h-5" aria-hidden="true" />,
                }}
              />
            )}
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {clubList.map((club) => (
                <li key={club.id}>
                  <ClubCard club={club} />
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-ink-muted">
              Une invitation à gérer une association ?{" "}
              <Link to="/invitations" className="font-medium text-brand-600 hover:text-brand-700 hover:underline">
                Voir mes invitations
              </Link>
            </p>
          </>
        )}
      </section>
    </div>
  );
};

export default ClubList;
