import BadgeCollection from "../../components/engagement/BadgeCollection";
import Alert from "../../components/ui/Alert";
import LoadingState from "../../components/ui/LoadingState";
import { useClubBadges } from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { ORGANIZATION_BADGE_GROUPS, organizationBadgeGroup } from "../../utils/engagement";
import { useReputationClub } from "./reputation-context";

/** Récompenses de l'association : badges obtenus et progression (équipe, seuils de l'API). */
export default function ClubBadgesPage() {
  const club = useReputationClub();
  const { data, isPending, error } = useClubBadges(club.id);

  if (isPending) return <LoadingState label="Chargement des badges…" />;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger les badges de l'association.")}</Alert>;

  return (
    <BadgeCollection
      title="Récompenses et progression"
      description="Les badges récompensent des événements réellement réalisés et des bénévoles mobilisés, jamais la création ou la publication d'un événement, ni la durée."
      earned={data.earned}
      progress={data.progress ?? []}
      groups={ORGANIZATION_BADGE_GROUPS}
      groupOf={organizationBadgeGroup}
      empty={{
        description:
          "Le premier événement clôturé avec au moins une participation validée débloquera le badge « Premier événement ».",
      }}
      archivedDescription="Ces badges ne sont plus attribués, mais l'association les a obtenus : ils restent acquis."
    />
  );
}
