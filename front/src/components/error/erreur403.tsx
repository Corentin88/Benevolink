import BackButton from "../../components/BackButton";

interface ErrorPageProps {
  title?: string;
  message?: string;
  icon?: string;
  fallbackTo?: string;
  fallbackLabel?: string;
}

export default function ErrorPage({
  title = "Accès refusé",
  message = "Cet événement n'existe pas ou ne vous appartient pas.",
  icon = "🔒",
  fallbackTo = "/",
  fallbackLabel = "Retour",
}: ErrorPageProps) {
  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center max-w-sm w-full shadow">
        <div className="text-5xl mb-4">{icon}</div>
        <h2 className="text-lg font-semibold text-gray-900 mb-2">{title}</h2>
        <p className="text-sm text-gray-500 mb-6">{message}</p>
        <BackButton
          fallbackTo={fallbackTo}
          label={fallbackLabel}
          className="mx-auto text-sm text-green-600 hover:underline"
        />
      </div>
    </div>
  );
}
