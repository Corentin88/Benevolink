import type { UseFormRegister, FieldErrors, UseFormSetValue } from "react-hook-form";
import AddressForm, { Address_Rules } from "./AddressForm";
import type { Profil } from "../interfaces/Profil";
import type { Address } from "../interfaces/Address";
import AddImageModal from "./AddImageModal";
import { useEffect, useState } from "react";

// Type pour les valeurs du formulaire de profil, sans l'adresse (id est définis côté serveur, latitude et longitude sont calculées)
export type ProfilFormValues = Omit<Profil, "address"> & {
  address: Omit<Address, "id" | "latitude" | "longitude">;
};

interface ProfilFormProps {
  register: UseFormRegister<any>; // accepte le register de n'importe quel formulaire
  errors: FieldErrors<any>; // accepte les errors de n'importe quel formulaire
  requireIdentity?: boolean; // si true, le prénom et le nom sont requis
  showAddress?: boolean; // si false, l'adresse n'est pas affichée
  setValue: UseFormSetValue<any>;

}

const DEFAULT_IMAGE = "https://static.vecteezy.com/ti/vecteur-libre/p1/2583163-don-charity-volunteer-help-social-avatar-heart-in-thest-silhouette-style-icon-gratuit-vectoriel.jpg";

const ProfilForm = ({
  register,
  setValue,
  errors,
  requireIdentity = false,
  showAddress = true,
  profil,
}: ProfilFormProps & { profil?: Profil }) => {
  const profilErrors = (errors as any).profil ?? {}; // errors.profil ou objet vide pour éviter les crashs

  // raccourci pour register avec le prefix "profil."
  // name: keyof garantit que name est une clé valide de ProfilFormValues
  // rules = {} par défaut si aucun rule n'est passé
  const reg = (name: keyof ProfilFormValues, rules = {}) =>
    (register as any)(`profil.${name}`, rules); //any car attend un path<T> type string mais construit dynamiquement

  //prend un label et retourne un objet avec la règle required
  const required = (label: string) => ({
    required: `${label} requis(e)`,
  });

  const [preview, setPreview] = useState<string>(DEFAULT_IMAGE);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    const image = profil?.profil_picture || DEFAULT_IMAGE;

  setPreview(image);

    setValue("profil.profil_picture", image, {
      shouldDirty: false,
    });
  }, [profil, setValue]);

  return (


    <div className="flex justify-center">
      <div className="w-full max-w-2xl bg-white text-neutral shadow-xl rounded-2xl p-10 space-y-8">

        <div className="space-y-4">

          <label className="text-sm font-semibold text-gray-700">
            Photo de profil
          </label>

          <input
            type="hidden"
            {...reg("profil_picture")}
          />

          {/* PREVIEW */}
          <div className="flex justify-center">
            <img
              src={preview}
              className="w-24 h-24 rounded-full object-cover border"
            />
          </div>


          {/* bouton ouvrir modal */}
          <button
            type="button"
            className="btn btn-outline w-full"
            onClick={() => setIsModalOpen(true)}
          >
            Ajouter une image
          </button>

          {/* modal */}
          <AddImageModal
            showTitle={false}
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            onAddImage={(image) => {
              const url = image.url || DEFAULT_IMAGE;

              setPreview(url);

              setValue("profil.profil_picture", url, {
                shouldDirty: true,
                shouldValidate: true,
              });

              setIsModalOpen(false);
            }}
          />

          {/* Prénom */}
          {/* <div className="space-y-2">
          <input {...reg("first_name", requireIdentity ? required("Prénom") : {})} />
        </div> */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-gray-700">
              Prénom {requireIdentity && <span className="text-red-500">*</span>}
            </label>
            <input
              placeholder="Votre prénom"
              id="first_name"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition"
              {...reg("first_name", requireIdentity ? required("Prénom") : {})} //reg utilise le raccourci pour register, required ajoute la règle required avec le label "Prénom"
            />
            {profilErrors.first_name && (
              <span className="text-red-500 text-xs">
                {profilErrors.first_name.message}
              </span>
            )}
          </div>

          {/* Nom */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-gray-700">
              Nom {requireIdentity && <span className="text-red-500">*</span>}
            </label>
            <input
              placeholder="Votre nom"
              id="last_name"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition"
              {...reg("last_name", requireIdentity ? required("Nom") : {})}
            />
            {profilErrors.last_name && (
              <span className="text-red-500 text-xs">
                {profilErrors.last_name.message}
              </span>
            )}
          </div>

          {/* Téléphone */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-gray-700">
              Téléphone
            </label>
            <input
              placeholder="Votre numéro"
              id="phone_number"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition"
              {...reg("phone_number")}
            />
            {profilErrors.phone_number && (
              <span className="text-red-500 text-xs">
                {profilErrors.phone_number.message}
              </span>
            )}
          </div>

          {/* Adresse */}
          {showAddress && (
            <AddressForm
              register={register}
              errors={errors}
              prefix="profil.address"
              requireAddress={Address_Rules.profile} //utilise la règles profile de addressForm(preset)
              showToolTips={true} //affiche les tooltips
            />
          )}
          {/* Bio */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-gray-700">Bio</label>
            <textarea
              placeholder="Parlez-nous de vous..."
              id="description"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition resize-none h-28"
              {...reg("description")}
            />
            {profilErrors.description && (
              <span className="text-red-500 text-xs">
                {profilErrors.description.message}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilForm;
