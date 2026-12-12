import { Link } from "react-router";
import AccessibilityPreferences from "../components/accessibility/AccessibilityPreferences";
import Card from "../components/ui/Card";

/**
 * Page « Accessibilité » (recette UX 3) : engagement, réglages d'affichage, limites connues et
 * moyen de signaler une difficulté. AUCUNE mention de conformité ni de taux : aucun audit RGAA
 * complet n'a été réalisé (une déclaration officielle exige un audit sur un échantillon de pages).
 */
export default function AccessibilityPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <header>
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">Accessibilité</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Bénévolink doit pouvoir être utilisé par toutes et tous, y compris au clavier, avec un lecteur d'écran, un zoom
          important ou un petit écran.
        </p>
      </header>

      <Card as="section" aria-labelledby="a11y-state">
        <h2 id="a11y-state" className="text-lg font-semibold text-ink">
          Notre démarche
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          Le site est développé en suivant le Référentiel général d'amélioration de l'accessibilité (RGAA 4.1.2), qui
          reprend les règles internationales WCAG. <strong className="text-ink">Aucun audit de conformité n'a encore été réalisé</strong> :
          nous n'annonçons donc ni niveau ni taux de conformité. Les corrections sont faites au fil des développements et
          des signalements.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-muted">
          <li>navigation complète au clavier, lien d'évitement « Aller au contenu », focus visible ;</li>
          <li>formulaires avec étiquettes, messages d'erreur annoncés, notes d'évaluation lisibles sans la couleur ;</li>
          <li>fenêtres modales fermées par Échap, focus conservé dans la fenêtre puis restitué ;</li>
          <li>animations réduites si votre système le demande, ou avec le réglage ci-dessous ;</li>
          <li>résultats de la carte également disponibles sous forme de liste.</li>
        </ul>
      </Card>

      <Card as="section" aria-labelledby="a11y-settings">
        <h2 id="a11y-settings" className="text-lg font-semibold text-ink">
          Réglages d'affichage
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-muted">
          Appliqués immédiatement et conservés dans ce navigateur, avec ou sans compte. Le zoom de votre navigateur reste
          utilisable en plus de ces réglages.
        </p>
        <AccessibilityPreferences />
      </Card>

      <Card as="section" aria-labelledby="a11y-limits">
        <h2 id="a11y-limits" className="text-lg font-semibold text-ink">
          Limites connues
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-muted">
          <li>
            La carte interactive ne permet pas de parcourir les marqueurs au clavier : utilisez la vue « Liste » de la{" "}
            <Link to="/recherche" className="font-medium text-brand-700 underline">
              recherche
            </Link>
            , qui présente les mêmes résultats.
          </li>
          <li>Les documents, images et justificatifs déposés par les utilisateurs peuvent ne pas être accessibles.</li>
          <li>Les fichiers PDF s'affichent avec le lecteur du navigateur, dont l'accessibilité varie.</li>
          <li>Les contrôles automatisés ne couvrent qu'une partie des pages ; la vérification avec lecteur d'écran reste à compléter.</li>
        </ul>
      </Card>

      <Card as="section" aria-labelledby="a11y-contact">
        <h2 id="a11y-contact" className="text-lg font-semibold text-ink">
          Signaler une difficulté
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          Si vous ne parvenez pas à accéder à un contenu ou à un service, écrivez-nous à{" "}
          <a href="mailto:contact@benevolink.fr?subject=Accessibilit%C3%A9" className="font-medium text-brand-700 underline">
            contact@benevolink.fr
          </a>{" "}
          en précisant la page concernée et votre équipement (navigateur, aide technique). Nous vous proposerons une
          alternative ou une réponse.
        </p>
      </Card>
    </div>
  );
}
