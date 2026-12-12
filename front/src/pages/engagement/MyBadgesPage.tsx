import FeaturedBadgesSection from "../../components/chat/FeaturedBadgesSection";
import BadgeCollection from "../../components/engagement/BadgeCollection";
import Alert from "../../components/ui/Alert";
import LoadingState from "../../components/ui/LoadingState";
import { useMyBadges } from "../../services/hooks/use-engagement.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { BADGE_GROUPS, badgeGroup } from "../../utils/engagement";

/** Collection de badges : pistes par famille, meilleur palier et progression (seuils de l'API). */
export default function MyBadgesPage() {
  const { data, isPending, error } = useMyBadges();

  if (isPending) return <LoadingState label="Chargement de vos badges…" />;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger vos badges.")}</Alert>;

  return (
    <div className="flex flex-col gap-6">
    <BadgeCollection
      title="Mes badges"
      description="Les badges récompensent des participations validées par les associations, jamais le temps passé. Une pénalité de karma ne retire aucun badge."
      earned={data.earned}
      progress={data.progress}
      groups={BADGE_GROUPS}
      groupOf={badgeGroup}
      empty={{
        description: "Votre première participation validée débloquera le badge « Premier pas » et lancera votre progression.",
        action: { label: "Trouver une mission", to: "/" },
      }}
      archivedDescription="Ces badges ne sont plus attribués, mais vous les avez obtenus : ils restent à vous."
    />
    <FeaturedBadgesSection earned={data.earned} />
    </div>
  );
}
