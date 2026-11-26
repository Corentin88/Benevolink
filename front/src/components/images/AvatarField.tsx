import Alert from "../ui/Alert";
import Avatar from "../ui/Avatar";
import LoadingState from "../ui/LoadingState";
import SingleImageField from "./SingleImageField";
import { useAvatar, useAvatarActions } from "../../services/hooks/use-images.service";
import { avatarSrc, imageSrcSet, imageUrl } from "../../utils/api-image";
import { pickVariant } from "../../utils/image-src";

/**
 * Photo de profil : envoi, remplacement, suppression (retour à l'avatar par défaut).
 * `legacyPicture` = valeur actuelle de `profil_picture` (ancienne URL externe conservée à l'affichage).
 */
const AvatarField = ({
  legacyPicture,
  first,
  last,
}: {
  legacyPicture?: string | null;
  first?: string | null;
  last?: string | null;
}) => {
  const avatar = useAvatar();
  const actions = useAvatarActions();
  if (avatar.isLoading) return <LoadingState label="Chargement de la photo…" />;
  if (avatar.isError || !avatar.data) return <Alert>La photo de profil n'a pas pu être chargée.</Alert>;
  const { active, pending, maxBytes } = avatar.data;
  const activeUrl = active?.src ? imageUrl(active.src, pickVariant(active.variants, 400)) : null;
  return (
    <SingleImageField
      dataCy="avatar-field"
      title="Photo de profil"
      description="Visible selon les règles de visibilité de votre profil. Sans photo, vos initiales sont affichées."
      shape="round"
      maxBytes={maxBytes}
      currentUrl={activeUrl ?? avatarSrc(legacyPicture)}
      currentSrcSet={active?.src ? imageSrcSet(active.src, active.variants) : undefined}
      currentAlt="Photo de profil actuelle"
      placeholder={<Avatar first={first} last={last} size="xl" className="h-full w-full text-2xl" />}
      canRemove={Boolean(active || pending)}
      analysing={pending?.status === "quarantined"}
      onUpload={(file, onProgress) => actions.upload.mutateAsync({ file, onProgress })}
      onRemove={() => actions.remove.mutateAsync()}
      removeTitle="Supprimer la photo de profil ?"
      removeMessage="Vos initiales seront affichées à la place de votre photo."
    />
  );
};

export default AvatarField;
