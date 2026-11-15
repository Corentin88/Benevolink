import { Link } from "react-router";
import { type UseFormRegister, type FieldErrors, type FieldValues, type Path, useWatch, type Control } from "react-hook-form";

//interface pour les props du composant extend avec les types génériques
interface AuthFieldsProps<T extends FieldValues> {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  control: Control<T>;
}

//fonction pour gérer les champs du formulaire
const AuthFields = <T extends FieldValues>({
  register,
  errors,
  control,

}: AuthFieldsProps<T>) => {
  const mailPath = "mail" as Path<T>; //chemin pour l'email
  const passwordPath = "password" as Path<T>; //chemin pour le mot de passe
  const confirmPasswordPath = "confirmPassword" as Path<T>; //chemin pour la confirmation du mot de passe
  const acceptTermsPath = "acceptTerms" as Path<T>; //chemin pour l'acceptation des termes
  const watchedPassword = useWatch({ control, name: passwordPath }); //surveille les changements du mot de passe
  const watchedConfirm = useWatch({ control, name: confirmPasswordPath }); //surveille les changements de la confirmation du mot de passe
  return (
    <>
      {/* Email */}
      <div>
        <label
          htmlFor="mail"
          className="block text-sm font-medium text-black"
        >
          Email:
        </label>
        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5 pl-3">
          <input
            id="mail"
            type="email"
            placeholder="Exemple@domaine.com"
            className="block w-full md:w-80 bg-transparent py-2 pr-3 pl-1 text-sm text-black placeholder-gray-500 focus:outline-none"
            {...register(mailPath, {
              required: "mail requis",
              pattern: {
                value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                message: "mail invalide",
              },
            })}
          />
        </div>
        {errors[mailPath] && (
          <span className="text-red-500 text-xs mt-1 block">
            {errors[mailPath].message as string}
          </span>
        )}
      </div>

      {/* Mot de passe */}
      <div>
        <label
          htmlFor="password"
          className="block text-sm font-medium text-black"
        >
          Mot de passe:
        </label>
        <div className="mt-2 relative flex items-center border border-gray-700 rounded-md bg-white/5 pl-3">
          <input
            id="password"
            type="password"
            placeholder="********"
            className="block w-full md:w-80 bg-transparent py-2 pr-3 pl-1 text-sm text-black placeholder-gray-500 focus:outline-none"
            {...register(passwordPath, {
              required: "Mot de passe requis",
              minLength: { value: 8, message: "Minimum 8 caractères" },
            })}
          />
        </div>
        {errors[passwordPath] && (
          <span className="text-red-500 text-xs mt-1 block">
            {errors[passwordPath].message as string}
          </span>
        )}
      </div>

      {/* Confirmer le mot de passe */}
      <div>
        <label
          htmlFor="confirmPassword"
          className="block text-sm font-medium text-black"
        >
          Confirmer le mot de passe:
        </label>
        <div className="mt-2 relative flex items-center border border-gray-700 rounded-md bg-white/5 pl-3">
          <input
            id="confirmPassword"
            type="password"
            placeholder="********"
            className="block w-full md:w-80 bg-transparent py-2 pr-3 pl-1 text-sm text-black placeholder-gray-500 focus:outline-none"
            {...register(confirmPasswordPath, {
              required: "Confirmation requise",
            })}
          />
        </div>
        {watchedConfirm && watchedPassword !== watchedConfirm && (
          <span className="text-red-500 text-xs mt-1 block">
            Les mots de passe ne correspondent pas
          </span>
        )}
      </div>

      {/* Conditions d'utilisation */}
      <div className="flex flex-col items-center gap-1">
        <label className="flex items-center gap-2 text-sm text-black">
          <input
            type="checkbox"
            {...register(acceptTermsPath, {
              required: "Vous devez accepter les conditions d'utilisation",
            })}
          />
          J'accepte les{" "}
          <Link
            to="/conditions"
            className="text-green-600 hover:underline font-semibold"
          >
            conditions d'utilisation
          </Link>
        </label>
        {errors[acceptTermsPath] && (
          <span className="text-red-500 text-xs">
            {errors[acceptTermsPath].message as string}
          </span>
        )}
      </div>
    </>
  );
};

export default AuthFields;
