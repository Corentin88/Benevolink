import { Link } from "react-router";
import { useToastStore } from "../../store/toast.store";
import { useEffect, useRef } from "react";
import Toast from "../../components/Toast";

const NotFoundPage = () => {
  // Récupère le toast depuis le session storage
  const { addToast } = useToastStore();
  // Vérifie si le toast a déjà été affiché
  const hasShownToast = useRef(false);

  // Affiche le toast si présent dans le session storage
useEffect(() => {
  // Récupère le toast du session storage
  const toast = sessionStorage.getItem("toast");
  // Si le toast existe et n'a pas déjà été affiché
  if (toast && !hasShownToast.current) {
    hasShownToast.current = true;
    // Parse le toast pour obtenir le message et le type
    const { message, type } = JSON.parse(toast);
    // Supprime le toast du session storage
    sessionStorage.removeItem("toast");
    // Affiche le toast
    addToast(message, type);
  }
}, [addToast]);

  return (
    <div className="min-h-screen flex flex-col justify-evenly md:flex-row md:justify-center bg-linear-to-b from-green-600/40 via-white/10 to-green-600/40 relative overflow-hidden">
      <div className="flex flex-col justify-center text-center items-center max-w-md px-4 md:ml-12 md:mb-12">
        <h1 className="md:text-8xl text-7xl font-extrabold text-green-700 mb-6">
          Oups !
        </h1>
        <p className="md:text-lg md:mb-6 mb-4 text-black font-semibold">
          On dirait que cette mission n’existe pas…
          <br />
          Mais ne vous inquiétez pas, il y a plein d’autres façons de vous
          engager !
        </p>
        <Link
          to="/"
          className="inline-block bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 transition"
        >
          Voir les missions disponibles
        </Link>
        <p className="text-sm text-black my-4 font-semibold">
          Vous n’êtes pas encore des nôtres ?
        </p>
        <Link
          to="/choose-signup"
          className="inline-block bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 transition"
        >
          S'inscrire
        </Link>
      </div>

      <div className="flex items-end justify-center md:justify-end mb-4 md:mb-12">
        <img
          src="/Page404light.png"
          alt=""
          width={648}
          height={648}
          className="w-60 md:w-96 h-auto"
        />
      </div>
      <Toast />
    </div>
  );
};

export default NotFoundPage;
