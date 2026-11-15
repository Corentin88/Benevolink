// CreateUserModal.tsx
// Modale permettant à un admin de créer un compte utilisateur COMPLET en une fois.
// On réutilise ProfilForm (photo, prénom, nom, tel, adresse, bio) + email + mdp + rôle.

import { useForm } from "react-hook-form";
import { isAxiosError } from "axios";
import { useId } from "react";
import Modal from "../../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../../components/ui/ModalSections";
import Button from "../../../../components/ui/Button";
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
    style: "border-line-strong text-ink-muted hover:border-brand-400",
    activeStyle: "bg-brand-100 border-brand-400 text-brand-700",
  },
  {
    value: "organisator",
    label: "Organisateur",
    style: "border-line-strong text-ink-muted hover:border-sky-400",
    activeStyle: "bg-sky-50 border-sky-400 text-sky-800",
  },
  {
    value: "admin",
    label: "Admin",
    style: "border-line-strong text-ink-muted hover:border-violet-400",
    activeStyle: "bg-violet-50 border-violet-400 text-violet-800",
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

  const titleId = useId();

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush dismissible={!isSubmitting}>
        <ModalHeader titleId={titleId} title="Créer un compte" onClose={onClose} />

        {/* ── CORPS SCROLLABLE ── */}
        <ModalBody className="space-y-6">

          {/* 1️⃣ RÔLE — boutons visuels */}
          <div>
            <p id="create-user-role" className="text-sm font-semibold text-ink block mb-2">
              Rôle <span className="text-red-600" aria-hidden="true">*</span>
            </p>
            <div className="flex gap-2" role="group" aria-labelledby="create-user-role">
              {ROLE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selectedRole === option.value}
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
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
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

        </ModalBody>

        {/* ── PIED DE PAGE ── */}
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={onClose} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button fullWidth onClick={handleSubmit(onSubmit)} loading={isSubmitting}>
            {isSubmitting ? "Création…" : "Créer le compte"}
          </Button>
        </ModalFooter>
    </Modal>
  );
}
