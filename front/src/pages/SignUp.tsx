import { Link, useNavigate, useLocation } from "react-router";
import { useForm } from "react-hook-form";
import { useState } from "react";
import AuthFields from "../components/Authfields";
import ProfilForm from "../components/Profilform";
import type { SignupData } from "../interfaces/User";
import { useSignup } from "../services/hooks/use-auth.service";

// Délai avant la redirection vers /login : laisse le temps de lire la confirmation
const REDIRECT_DELAY_MS = 6000;

const SignUp = () => {
  const navigate = useNavigate();
  const signup = useSignup();
  const location = useLocation();
  // Intention choisie sur /choose-signup : adapte les textes uniquement. Le compte est unique et
  // toujours créé bénévole ; l'activité d'organisateur s'ouvre en créant une association.
  const wantsToOrganize = (location.state as { intent?: "organizer" | "volunteer" } | null)?.intent === "organizer";

  const [step, setStep] = useState<1 | 2>(1); //on commence à l'étape 1 et on ne peut avoir que 2 étapes
  const [isModalOpen, setIsModalOpen] = useState(false);
  // Adresse saisie, rappelée dans la confirmation (e-mail de vérification envoyé par l'API)
  const [signedUpMail, setSignedUpMail] = useState("");

  const {
    register, //fonction pour enregistrer les champs du formulaire
    handleSubmit, //fonction pour soumettre le formulaire
    setValue,
    trigger, //permet de valider les champs, si étape 1 valide, on passe à étape 2
    control,// objet nécessaire pour useWatch de Authfields
    formState: { errors },
  } = useForm<SignupData>({ mode: "onChange" }); // Validation en temps réel (onChange)

  //fonction qui valide l'étape 1 et passe à l'étape 2
  const goToStep2 = async () => {
    const isValid = await trigger([
      "mail",
      "password",
      "confirmPassword",
      "acceptTerms",
    ]);
    if (isValid) setStep(2);
  };

  //fonction pour gérer la soumission du formulaire
  const onSubmit = async (data: SignupData) => {
    const { confirmPassword, acceptTerms, ...userData } = data;
    const user = { ...userData };

    try {

      await signup.mutateAsync(user);
      setSignedUpMail(user.mail);

      setIsModalOpen(true);
      setTimeout(() => {
        navigate("/login");
      }, REDIRECT_DELAY_MS);

    } catch {
      // Échec ignoré : aucun message n'est affiché à l'utilisateur (comportement existant)
    }
  };

  const modalText = wantsToOrganize
    ? "Compte créé avec succès. Confirmez votre adresse e-mail, puis créez votre première association depuis « Mon compte ». Le même compte vous permet aussi d’être bénévole."
    : "Bienvenue parmi les bénévoles. Le même compte vous permettra aussi d’organiser des événements en créant ou en rejoignant une association.";

  const titleText = wantsToOrganize
    ? "Créer un compte pour organiser"
    : "Inscription bénévole";

  return (
    <>

      <form onSubmit={handleSubmit(onSubmit)} className="w-full">
        {/* Étape 1 */}
        {step === 1 && (
          <div className="flex flex-col items-center justify-start px-4 py-24 md:py-24">
            <h1 className="text-2xl md:text-3xl font-bold text-black mb-24 md:mb-12 text-center">
              {titleText}
            </h1>

            <div
              className="w-full max-w-xs md:max-w-sm space-y-6"
            >

              <AuthFields
                register={register}
                errors={errors}
                control={control}
              />

              <div className="flex flex-col items-center ">
                <button
                  type="button"
                  onClick={goToStep2}
                  className="rounded-md w-full  mt-4 bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 transition"
                >
                  Continuer
                </button>
                <p className="text-sm text-black mt-2">
                  Dejà un compte ?{" "}
                  <Link to="/login" className="text-green-600 hover:underline">
                    Se connecter
                  </Link>
                </p>
              </div>

            </div>
          </div>
        )}

        {/* Étape 2 */}
        {step === 2 && (
          <div className="flex flex-col items-center justify-center pb-24">
            <div className="md:w-4xl w-full flex flex-col justify-center">
              <ProfilForm
                register={register}
                errors={errors}
                requireIdentity={true}
                setValue={setValue}
                showAddress={!wantsToOrganize}
              />

              <div className="flex gap-2 mt-4">
                <button
                  type="button"
                  className="rounded-md w-1/2 bg-gray-200 text-black py-2 hover:bg-gray-400 transition"
                  onClick={() => setStep(1)}
                >
                  Retour
                </button>

                <button
                  type="submit"
                  className="rounded-md w-1/2 bg-black text-white py-2 hover:bg-gray-700 transition"
                >
                  Continuer
                </button>
              </div>
            </div>
          </div>
        )}

      </form>

      {isModalOpen && (
        <dialog className="modal modal-open">
          <div className="modal-box bg-green-600">
            <h3 className="font-bold text-lg text-white text-center">
              Inscription réussie
            </h3>
            <p className="pt-4 text-white text-center">
              {modalText}
            </p>
            <p role="status" className="py-4 text-white text-center text-sm">
              Un e-mail de vérification a été envoyé à{" "}
              <span className="font-semibold break-all">{signedUpMail}</span>. Cliquez sur le lien qu'il contient
              pour confirmer votre adresse : c'est nécessaire pour créer une association ou accepter une invitation.
            </p>
          </div>
        </dialog>
      )}
    </>
  );
};

export default SignUp;
