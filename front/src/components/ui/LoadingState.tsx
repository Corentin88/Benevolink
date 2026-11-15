interface LoadingStateProps {
  label?: string;
  className?: string;
}

/**
 * Chargement du Design System : texte discret de Notifications
 * + spinner, annoncé aux lecteurs d'écran via role="status".
 */
const LoadingState = ({ label = "Chargement…", className = "" }: LoadingStateProps) => (
  <div
    role="status"
    aria-live="polite"
    className={`flex flex-col items-center justify-center gap-3 py-16 text-ink-subtle ${className}`}
  >
    <span className="loading loading-spinner loading-md text-brand-600" aria-hidden="true" />
    <p className="text-sm">{label}</p>
  </div>
);

export default LoadingState;
