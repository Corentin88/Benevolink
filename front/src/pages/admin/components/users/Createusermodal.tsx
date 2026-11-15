// CreateUserModal.tsx
// Modale permettant à un admin de créer un compte utilisateur COMPLET en une fois.
// On réutilise ProfilForm (photo, prénom, nom, tel, adresse, bio) + email + mdp + rôle.

import { useForm } from "react-hook-form";
import { isAxiosError } from "axios";
import { X } from "lucide-react";
import { ProfileApi } from "../../../../services/api/Profile.api";
import ProfilForm from "../../../../components/Profilform";

// ──────────────────────────────────────────────
// TYPE : structure complète du formulaire
// C'est exactement ce que le back-end attend sur POST /user (route réservée aux admins)
// ──────────────────────────────────────────────
interface CreateUserFormValues {
  mail: string;
  password: string;
  role: "volunteer" | "organisator" | "admin";
  profil: {
    first_name: string;
    last_name: string;
    phone_number?: string;
    description?: string;
    profil_picture?: string;
    address?: {
      num?: string;
      street?: string;
      city?: string;
      postal_code?: string;
      country?: string;
    };
  };
}

// ──────────────────────────────────────────────
// PROPS
// ──────────────────────────────────────────────
interface CreateUserModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

// Boutons de sélection du rôle
const ROLE_OPTIONS: {
  value: "volunteer" | "organisator" | "admin";
  label: string;
  style: string;
  activeStyle: string;
}[] = [
  {
    value: "volunteer",
    label: "Bénévole",
    style: "border-gray-200 text-gray-600 hover:border-green-400",
    activeStyle: "bg-green-100 border-green-400 text-green-700",
  },
  {
    value: "organisator",
    label: "Organisateur",
    style: "border-gray-200 text-gray-600 hover:border-blue-400",
    activeStyle: "bg-blue-100 border-blue-400 text-blue-700",
  },
  {
    value: "admin",
    label: "Admin",
    style: "border-gray-200 text-gray-600 hover:border-red-400",
    activeStyle: "bg-red-100 border-red-400 text-red-700",
  },
];

export default function CreateUserModal({ onClose, onSuccess }: CreateUserModalProps) {

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserFormValues>({
    defaultValues: {
      role: "volunteer",
    },
  });

  const selectedRole = watch("role");

  const onSubmit = async (data: CreateUserFormValues) => {
    try {
      await ProfileApi.createUserByAdmin(data);
      onSuccess();
      onClose();
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        alert("Cet email est déjà utilisé.");
      } else {
        console.error("Erreur création user :", error);
        alert("Une erreur est survenue. Veuillez réessayer.");
      }
    }
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={handleBackdropClick}
    >
      {/*
        max-w-2xl  → plus large que l'ancienne version pour accueillir ProfilForm
        max-h-[90vh] + overflow-y-auto → scroll si le contenu est trop grand
      */}
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">

        {/* ── EN-TÊTE ── */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="text-lg font-semibold text-gray-900">Créer un compte</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── CORPS SCROLLABLE ── */}
        <div className="overflow-y-auto flex-1 p-6 space-y-6">

          {/* 1️⃣ RÔLE — boutons visuels */}
          <div>
            <label className="text-sm font-semibold text-gray-700 block mb-2">
              Rôle <span className="text-red-500">*</span>
            </label>
            <div className="flex gap-2">
              {ROLE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setValue("role", option.value)}
                  className={`
                    flex-1 py-2 rounded-lg text-sm font-medium border transition
                    ${selectedRole === option.value ? option.activeStyle : option.style}
                  `}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <input type="hidden" {...register("role", { required: true })} />
          </div>

          {/* 2️⃣ EMAIL + MOT DE PASSE */}
          <div className="bg-gray-50 rounded-xl p-4 space-y-4">
            <h3 className="text-sm font-semibold text-gray-700">
              Identifiants de connexion
            </h3>

            {/* Email */}
            <div>
              <label className="text-sm font-medium text-gray-700 block mb-1">
                Email <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                placeholder="jean.dupont@email.com"
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                {...register("mail", {
                  required: "Email requis",
                  pattern: {
                    value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    message: "Email invalide",
                  },
                })}
              />
              {errors.mail && (
                <span className="text-red-500 text-xs mt-1 block">{errors.mail.message}</span>
              )}
            </div>

            {/* Mot de passe */}
            <div>
              <label className="text-sm font-medium text-gray-700 block mb-1">
                Mot de passe <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                placeholder="Minimum 8 caractères"
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                {...register("password", {
                  required: "Mot de passe requis",
                  minLength: { value: 8, message: "Minimum 8 caractères" },
                })}
              />
              {errors.password && (
                <span className="text-red-500 text-xs mt-1 block">{errors.password.message}</span>
              )}
            </div>
          </div>

          {/*
            3️⃣ PROFIL COMPLET — on réutilise ProfilForm !
            register et setValue viennent de notre useForm local
            ProfilForm enregistre ses champs sous "profil.prénom", "profil.nom" etc.
            ce qui correspond exactement à notre type CreateUserFormValues.profil
          */}
          <ProfilForm
            register={register}
            setValue={setValue}
            errors={errors}
            requireIdentity={true}   // prénom + nom obligatoires
            showAddress={true}       // on affiche l'adresse
          />

        </div>

        {/* ── PIED DE PAGE ── */}
        <div className="flex gap-3 px-6 py-4 border-t border-gray-100 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50 transition"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleSubmit(onSubmit)}
            disabled={isSubmitting}
            className="flex-1 py-2.5 rounded-xl bg-green-600 text-white text-sm font-medium hover:bg-green-700 transition disabled:opacity-50"
          >
            {isSubmitting ? "Création…" : "Créer le compte"}
          </button>
        </div>

      </div>
    </div>
  );
}
