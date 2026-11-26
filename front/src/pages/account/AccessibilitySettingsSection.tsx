import { useEffect } from "react";
import { Link, useLocation } from "react-router";
import AccessibilityPreferences from "../../components/accessibility/AccessibilityPreferences";
import Card from "../../components/ui/Card";
import SectionHeader from "../../components/ui/SectionHeader";

/** Section « Accessibilité » des paramètres (#accessibilite) : mêmes réglages que la page publique. */
const AccessibilitySettingsSection = () => {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#accessibilite") document.getElementById("accessibilite")?.scrollIntoView({ block: "start" });
  }, [hash]);
  return (
    <Card as="section" id="accessibilite" aria-labelledby="accessibilite-title">
      <div id="accessibilite-title">
        <SectionHeader
          as="h2"
          className="!mb-2"
          title="Accessibilité"
          description="Réglages d'affichage conservés dans ce navigateur (ils s'appliquent aussi sans être connecté)."
        />
      </div>
      <AccessibilityPreferences />
      <p className="mt-4 text-xs text-ink-muted">
        <Link to="/accessibilite" className="font-medium text-brand-700 underline">
          Notre démarche d'accessibilité et signaler une difficulté
        </Link>
      </p>
    </Card>
  );
};

export default AccessibilitySettingsSection;
