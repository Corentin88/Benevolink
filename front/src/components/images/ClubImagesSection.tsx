import { useState } from "react";
import { Building2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import LoadingState from "../ui/LoadingState";
import SingleImageField from "./SingleImageField";
import { useClubImageActions, useClubImages } from "../../services/hooks/use-images.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { imageSrcSet, imageUrl } from "../../utils/api-image";
import { pickVariant } from "../../utils/image-src";
import type { ImageAsset } from "../../interfaces/ImageAsset";
import type { Image } from "../../interfaces/Image";

/**
 * Logo et couverture d'une association existante (équipe) : envoi, remplacement, suppression.
 * Les anciennes images par URL (lecture seule) peuvent être remplacées ou retirées.
 */
const ClubImagesSection = ({ clubId, legacy, disabled = false }: { clubId: number; legacy?: Image[]; disabled?: boolean }) => {
  const images = useClubImages(clubId);
  const actions = useClubImageActions(clubId);
  const [confirmLegacy, setConfirmLegacy] = useState(false);
  const [error, setError] = useState("");

  if (images.isLoading) return <LoadingState label="Chargement des images…" />;
  if (images.isError || !images.data) return <Alert>Les images de l'association n'ont pas pu être chargées.</Alert>;
  const { logo, cover, legacyCount, rules } = images.data;

  const url = (asset: ImageAsset | null, max: number) =>
    asset?.src ? imageUrl(asset.src, pickVariant(asset.variants, max)) : null;
  const set = (asset: ImageAsset | null) => (asset?.src ? imageSrcSet(asset.src, asset.variants) : undefined);
  const legacyImage = legacyCount > 0 ? legacy?.[0] : undefined;
  const showLegacy = Boolean(legacyImage) && !cover.active;

  return (
    <div className="flex flex-col gap-6" data-cy="club-images">
      <SingleImageField
        dataCy="club-logo"
        title="Logo"
        description="Image carrée conseillée, affichée sur la fiche et les listes."
        shape="square"
        maxBytes={rules.logo}
        currentUrl={url(logo.active, 400)}
        currentSrcSet={set(logo.active)}
        currentAlt="Logo actuel de l'association"
        placeholder={<Building2 className="h-10 w-10 text-brand-600" aria-hidden="true" />}
        canRemove={Boolean(logo.active || logo.pending)}
        analysing={logo.pending?.status === "quarantined"}
        disabled={disabled}
        onUpload={(file, onProgress) => actions.upload.mutateAsync({ kind: "logo", file, onProgress })}
        onRemove={() => actions.remove.mutateAsync("logo")}
        removeTitle="Supprimer le logo ?"
        removeMessage="Le logo sera retiré de la fiche de l'association."
      />

      <SingleImageField
        dataCy="club-cover"
        title="Couverture"
        description="Image large affichée en haut de la fiche de l'association."
        shape="wide"
        maxBytes={rules.cover}
        currentUrl={url(cover.active, 800) ?? (showLegacy ? (legacyImage?.url ?? null) : null)}
        currentSrcSet={set(cover.active)}
        currentAlt="Couverture actuelle de l'association"
        placeholder={<Building2 className="h-10 w-10 text-brand-600" aria-hidden="true" />}
        canRemove={Boolean(cover.active || cover.pending)}
        analysing={cover.pending?.status === "quarantined"}
        disabled={disabled}
        replaceLabel={showLegacy ? "Remplacer par une image téléversée" : "Remplacer"}
        onUpload={(file, onProgress) => actions.upload.mutateAsync({ kind: "cover", file, onProgress })}
        onRemove={() => actions.remove.mutateAsync("cover")}
        removeTitle="Supprimer la couverture ?"
        removeMessage="La couverture sera retirée de la fiche de l'association."
        extra={
          legacyCount > 0 && (
            <div className="flex flex-col gap-2 rounded-lg bg-gray-50 p-3 text-xs text-ink-muted">
              <p>
                {showLegacy
                  ? "L'image affichée est une ancienne image liée par adresse web : remplacez-la par une image téléversée."
                  : "Une ancienne image liée par adresse web existe encore pour cette association."}
              </p>
              <div>
                <Button size="sm" variant="danger-soft" className="min-h-10" disabled={disabled} onClick={() => setConfirmLegacy(true)}>
                  Retirer l'ancienne image
                </Button>
              </div>
              {error && <Alert>{error}</Alert>}
            </div>
          )
        }
      />

      <ConfirmDialog
        isOpen={confirmLegacy}
        title="Retirer l'ancienne image ?"
        message="L'ancienne image liée par adresse web sera retirée de l'association. Cette action est définitive."
        confirmLabel="Retirer"
        tone="danger"
        loading={actions.removeLegacy.isPending}
        onCancel={() => setConfirmLegacy(false)}
        onConfirm={async () => {
          setError("");
          try {
            await actions.removeLegacy.mutateAsync();
          } catch (e) {
            setError(getApiErrorMessage(e, "Le retrait a échoué."));
          }
          setConfirmLegacy(false);
        }}
      />
    </div>
  );
};

export default ClubImagesSection;
