import { useForm } from "react-hook-form";
import { useId } from "react";
import Modal from "../../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../../components/ui/ModalSections";
import Button from "../../../../components/ui/Button";
import ProfilForm from "../../../../components/Profilform";
import type { UserDetails } from "../../../../interfaces/User";
import { ProfileApi } from "../../../../services/api/Profile.api";

interface EditUserFormValues {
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
  // Champs séparés pour les credentials (email/mdp)
  mail?: string;
  password?: string;
}

interface EditUserModalProps {
  user: UserDetails;
  onClose: () => void;
  onSuccess: () => void;
}

export default function EditUserModal({ user, onClose, onSuccess }: EditUserModalProps) {

  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } =
    useForm<EditUserFormValues>({
      defaultValues: {
        profil: {
          first_name:     user.profil?.[0]?.first_name     ?? "",
          last_name:      user.profil?.[0]?.last_name      ?? "",
          phone_number:   user.profil?.[0]?.phone_number   ?? "",
          description:    user.profil?.[0]?.description    ?? "",
          profil_picture: user.profil?.[0]?.profil_picture ?? "",
          address: {
            num:         user.profil?.[0]?.address?.num         ?? "",
            street:      user.profil?.[0]?.address?.street      ?? "",
            city:        user.profil?.[0]?.address?.city        ?? "",
            postal_code: user.profil?.[0]?.address?.postal_code ?? "",
            country:     user.profil?.[0]?.address?.country     ?? "",
          },
        },
        mail:     user.mail ?? "",
        password: "",  // vide par défaut, on ne pré-remplit jamais un mot de passe
      },
    });

  const onSubmit = async (data: EditUserFormValues) => {
    try {
      // 1️⃣ Met à jour le profil (prénom, nom, photo, adresse...)
      await ProfileApi.updateProfileByAdmin(user.id, data.profil);

      // 2️⃣ Met à jour email/password SEULEMENT si l'admin a rempli ces champs
      //    On construit un objet avec seulement les champs non vides
      const credentials: { mail?: string; password?: string } = {};
      if (data.mail && data.mail !== user.mail) {
        credentials.mail = data.mail;
      }
      if (data.password && data.password.trim() !== "") {
        credentials.password = data.password;
      }
      // N'envoie la requête que s'il y a quelque chose à changer
      if (Object.keys(credentials).length > 0) {
        await ProfileApi.updateCredentialsByAdmin(user.id, credentials);
      }

      onSuccess();
      onClose();
    } catch (error) {
      console.error("Erreur lors de la mise à jour :", error);
      alert("Une erreur est survenue. Veuillez réessayer.");
    }
  };

  const titleId = useId();

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush dismissible={!isSubmitting}>
        <ModalHeader titleId={titleId} title="Modifier l'utilisateur" subtitle={user.mail} onClose={onClose} />

        {/* Corps scrollable */}
        <ModalBody className="space-y-4">

          {/* Profil (prénom, nom, photo, adresse...) */}
          <ProfilForm
            register={register}
            setValue={setValue}
            errors={errors}
            requireIdentity={true}
            showAddress={true}
            profil={user.profil?.[0]}
          />

          {/* ── Section credentials (email + mot de passe) ── */}
          <div className="bg-surface rounded-2xl border border-line p-5 space-y-4">
            <h3 className="text-sm font-semibold text-ink border-b border-line pb-2">
              Email et mot de passe
            </h3>

            {/* Email */}
            <div className="space-y-1">
              <label className="text-sm font-medium text-gray-700">
                Email
              </label>
              <input
                type="email"
                placeholder="Nouvel email"
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                {...register("mail")}
              />
            </div>

            {/* Mot de passe */}
            <div className="space-y-1">
              <label className="text-sm font-medium text-gray-700">
                Nouveau mot de passe
              </label>
              <input
                type="password"
                // placeholder explique que c'est optionnel
                placeholder="Laisser vide pour ne pas changer"
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                {...register("password")}
              />
              <p className="text-xs text-gray-400">
                Minimum 8 caractères. Laisser vide pour conserver le mot de passe actuel.
              </p>
            </div>
          </div>

        </ModalBody>

        {/* Pied de page */}
        <ModalFooter>
          <Button variant="secondary" fullWidth onClick={onClose} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button fullWidth onClick={handleSubmit(onSubmit)} loading={isSubmitting}>
            {isSubmitting ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </ModalFooter>
    </Modal>
  );
}
