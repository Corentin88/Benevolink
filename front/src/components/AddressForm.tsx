// import type garantit que le code est éliminé en production, existe seulement pour la vérification de type
import type {
  FieldError,
  FieldErrors,
  FieldValues,
  Path,
  RegisterOptions,
  UseFormRegister,
} from "react-hook-form";

import { RiQuestionLine } from "react-icons/ri";

//définis les champs d'adresse qui sont requis
export interface AddressRequiredRules {
  street?: boolean;
  city?: boolean;
  postal_code?: boolean;
  country?: boolean;
}

// presets pour les règles d'adresse, "satisfies" garantit que le type est correct
export const Address_Rules = {
  profile: {
    city: true,
    postal_code: true,
    country: true,
  } satisfies AddressRequiredRules,
  clubOrEvent: {
    street: true,
    city: true,
    postal_code: true,
    country: true,
  } satisfies AddressRequiredRules,
} as const;// rend l'objet immuable pour éviter les modifications accidentelles

// interface pour les props du composant
interface AddressFormProps<T extends FieldValues> {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  prefix?: string; // le chemin sous lequel enregistrer les champs
  requireAddress?: AddressRequiredRules; // champs requis
  showToolTips?: boolean; // afficher les tooltips
}

const AddressForm = <T extends FieldValues>({
  register,
  errors,
  prefix = "address",// chemin par défaut
  requireAddress = {},// règles par défaut, tout est optionnel
  showToolTips = false,// tooltips par défaut, désactivés
}: AddressFormProps<T>) => {
  //prefix.split(".") réduit l'objet errors pour obtenir les erreurs spécifiques à cette adresse
  //reduce() parcourt le tableau, acc est l'accumulateur, key est l'élément actuel
  //acc?.[key] accède à la propriété correspondante dans l'objet
  //?? {} gère le cas où nestedErrors est undefined
  const nestedErrors = (prefix
    .split(".")
    .reduce<FieldErrors | undefined>(
      (acc, key) => acc?.[key] as FieldErrors | undefined,
      errors,
    ) ?? {}) as Partial<Record<string, FieldError>>;

  //raccourci pour gérer les erreurs de validation
  const req = (label: string) =>
    ({ required: `${label} est requis(e)` }) as RegisterOptions<T>;

  return (
    <div className="bg-white p-6 rounded-lg shadow">
      <h2 className="text-xl font-semibold text-black border-b pb-2 mb-6">
        Adresse
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Numéro */}
        <div>
          <label htmlFor="num" className="text-sm font-medium text-black block mb-1">
            Numéro
          </label>
          <input
            className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-500"
            placeholder="12"
            id="num"
            {...register(`${prefix}.num` as Path<T>)}
          />
        </div>

        {/* Rue */}
        <div>
          <label htmlFor="street" className="text-sm font-medium text-black block mb-1">
            Rue
            {requireAddress.street && (<><span className="text-red-700" aria-hidden="true">*</span><span className="sr-only"> (obligatoire)</span></>)} {/* champ requis avec preset "clubOrEvent" */}
          </label>
          <input
            className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-500"
            placeholder="rue de la Solidarité"
            id="street"
            {...register(
              `${prefix}.street` as Path<T>,// reçoit soit préfix address.street soit préfix profile.address.street
              requireAddress.street ? req("La rue") : {},
            )}
          />
          {nestedErrors.street && (
            <span role="alert" className="text-red-700 text-xs mt-1 block">
              {nestedErrors.street.message}
            </span>
          )}
        </div>

        {/* Ville */}
        <div>
          <label htmlFor="city" className="text-sm font-medium text-black block mb-1">
            Ville{" "}
            {requireAddress.city && (
              <>
                <span className="text-red-700" aria-hidden="true">*</span><span className="sr-only"> (obligatoire)</span>
                {showToolTips && (
                <span
                  title="Nous en avons besoin pour vous trouver les événements les plus proche de vous"
                  className="inline-flex items-center ml-1 text-gray-500 cursor-help"
                >
                  <RiQuestionLine aria-hidden="true" />
                  <span className="sr-only"> (utilisé pour vous proposer les événements proches)</span>
                </span>
                )}
              </>
            )}
          </label>
          <input
            className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-500"
            placeholder="Paris"
            id="city"
            {...register(
              `${prefix}.city` as Path<T>,
              requireAddress.city ? req("La ville") : {},
            )}
          />
          {nestedErrors.city && (
            <span role="alert" className="text-red-700 text-xs mt-1 block">
              {nestedErrors.city.message}
            </span>
          )}
        </div>

        {/* Code postal */}
        <div>
          <label htmlFor="postal_code" className="text-sm font-medium text-black block mb-1">
            Code postal{" "}
            {requireAddress.postal_code && (
              <>
                <span className="text-red-700" aria-hidden="true">*</span><span className="sr-only"> (obligatoire)</span>
                {showToolTips && (
                <span
                  title="Nous en avons besoin pour vous trouver les événements les plus proche de vous"
                  className="inline-flex items-center ml-1 text-gray-500 cursor-help"
                >
                  <RiQuestionLine aria-hidden="true" />
                  <span className="sr-only"> (utilisé pour vous proposer les événements proches)</span>
                </span>
                )}
              </>
            )}
          </label>
          <input
            className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-500"
            placeholder="75000"
            id="postal_code"
            {...register(
              `${prefix}.postal_code` as Path<T>,
              requireAddress.postal_code ? req("Le code postal") : {},
            )}
          />
          {nestedErrors.postal_code && (
            <span role="alert" className="text-red-700 text-xs mt-1 block">
              {nestedErrors.postal_code.message}
            </span>
          )}
        </div>

        {/* Pays */}
        <div className="md:col-span-2">
          <label htmlFor="country"
            className="text-sm font-medium text-black block mb-1"

          >
            Pays{" "}
            {requireAddress.country && (
              <>
                <span className="text-red-700" aria-hidden="true">*</span><span className="sr-only"> (obligatoire)</span>
                {showToolTips && (
                <span
                  title="Nous en avons besoin pour vous trouver les événements les plus proche de vous"
                  className="inline-flex items-center ml-1 text-gray-500 cursor-help"
                >
                  <RiQuestionLine aria-hidden="true" />
                  <span className="sr-only"> (utilisé pour vous proposer les événements proches)</span>
                </span>
                )}
              </>
            )}
          </label>
          <input
            className="w-full border border-gray-300 rounded-md p-2 text-black focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-500"
            placeholder="France"
            id="country"
            {...register(
              `${prefix}.country` as Path<T>,
              requireAddress.country ? req("Le pays") : {},
            )}
          />
          {nestedErrors.country && (
            <span role="alert" className="text-red-700 text-xs mt-1 block">
              {nestedErrors.country.message}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default AddressForm;
