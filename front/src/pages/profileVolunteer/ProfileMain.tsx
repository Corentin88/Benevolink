import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Settings, UserRound } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { buttonClasses } from "../../components/ui/button.styles";
import { ProfileApi } from "../../services/api/Profile.api";
import { useProfil } from "../../services/hooks/use-profil.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import type { Profil } from "../../interfaces/Profil";

interface ProfileForm {
  first_name: string;
  last_name: string;
  description: string;
  phone_number: string;
  profil_picture: string;
  num: string;
  street: string;
  city: string;
  postal_code: string;
  country: string;
}

const inputClass = "input input-bordered w-full bg-surface text-ink";

const toForm = (p: Profil): ProfileForm => ({
  first_name: p.first_name ?? "",
  last_name: p.last_name ?? "",
  description: p.description ?? "",
  phone_number: p.phone_number ?? "",
  profil_picture: p.profil_picture ?? "",
  num: p.address?.num ?? "",
  street: p.address?.street ?? "",
  city: p.address?.city ?? "",
  postal_code: p.address?.postal_code ?? "",
  country: p.address?.country ?? "",
});

/** Avatar : photo par URL, repli sur les initiales si absente ou illisible. */
const Avatar = ({ url, first, last }: { url?: string; first: string; last: string }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase() || "?";
  const fullName = `${first} ${last}`.trim();
  if (url && failedUrl !== url) {
    return (
      <img
        src={url}
        alt={`Photo de ${fullName}`}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(url)}
        className="w-20 h-20 rounded-full object-cover bg-gray-100 shrink-0"
      />
    );
  }
  return (
    <div
      className="w-20 h-20 shrink-0 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-2xl font-semibold"
      role="img"
      aria-label={`Initiales de ${fullName}`}
    >
      {initials}
    </div>
  );
};

const Field = ({ label, error, children }: { label: string; error?: string; children: ReactNode }) => (
  <label className="block">
    <span className="block text-sm font-medium text-ink mb-1">{label}</span>
    {children}
    {error && (
      <span role="alert" className="block text-xs text-red-700 mt-1">
        {error}
      </span>
    )}
  </label>
);

const Info = ({ label, value }: { label: string; value?: string }) => (
  <div>
    <dt className="text-xs text-ink-subtle">{label}</dt>
    <dd className="text-sm text-ink break-words">{value || "Non renseigné"}</dd>
  </div>
);

const ProfileEditor = ({ profile, onDone }: { profile: Profil; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<ProfileForm>({ defaultValues: toForm(profile) });

  const save = useMutation({
    mutationFn: (v: ProfileForm) => {
      const hasAddress = [v.num, v.street, v.city, v.postal_code, v.country].some((x) => x.trim());
      return ProfileApi.updateProfile({
        first_name: v.first_name.trim(),
        last_name: v.last_name.trim(),
        description: v.description.trim(),
        phone_number: v.phone_number.trim() || undefined,
        profil_picture: v.profil_picture.trim() || undefined,
        ...(hasAddress
          ? {
              address: {
                num: v.num.trim() || undefined,
                street: v.street.trim() || undefined,
                city: v.city.trim(),
                postal_code: v.postal_code.trim(),
                country: v.country.trim(),
              },
            }
          : {}),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["profil", "me"] });
      onDone();
    },
  });

  const [pictureRaw, firstName, lastName] = useWatch({ control, name: ["profil_picture", "first_name", "last_name"] });
  const pictureUrl = (pictureRaw ?? "").trim();
  const required = { required: "Champ obligatoire." };
  const addressRequired = (value: string, all: ProfileForm) =>
    ![all.num, all.street, all.city, all.postal_code, all.country].some((x) => x.trim()) ||
    !!value.trim() ||
    "Requis pour enregistrer une adresse.";

  return (
    <Card elevated>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="space-y-4">
        <div className="flex items-center gap-4">
          <Avatar
            url={/^https?:\/\//i.test(pictureUrl) ? pictureUrl : undefined}
            first={firstName ?? ""}
            last={lastName ?? ""}
          />
          <p className="text-xs text-ink-subtle">
            Aperçu de la photo. Le téléversement de fichier n&apos;est pas disponible : indiquez l&apos;adresse (URL) d&apos;une
            image.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prénom" error={errors.first_name?.message}>
            <input className={inputClass} maxLength={50} autoComplete="given-name" {...register("first_name", required)} />
          </Field>
          <Field label="Nom" error={errors.last_name?.message}>
            <input className={inputClass} maxLength={50} autoComplete="family-name" {...register("last_name", required)} />
          </Field>
          <Field label="Téléphone" error={errors.phone_number?.message}>
            <input
              className={inputClass}
              type="tel"
              maxLength={20}
              autoComplete="tel"
              {...register("phone_number", {
                pattern: { value: /^[0-9 +().-]*$/, message: "Chiffres, espaces et + ( ) . - uniquement." },
              })}
            />
          </Field>
          <Field label="Photo (URL https)" error={errors.profil_picture?.message}>
            <input
              className={inputClass}
              type="url"
              maxLength={255}
              placeholder="https://…"
              {...register("profil_picture", { pattern: { value: /^(https?:\/\/\S*)?$/i, message: "URL http(s) attendue." } })}
            />
          </Field>
        </div>

        <Field label="À propos de vous" error={errors.description?.message}>
          <textarea
            className="textarea textarea-bordered w-full bg-surface text-ink min-h-28"
            maxLength={2000}
            {...register("description")}
          />
        </Field>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-ink mb-1">Adresse</legend>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="N°">
              <input className={inputClass} autoComplete="off" {...register("num")} />
            </Field>
            <div className="sm:col-span-3">
              <Field label="Rue">
                <input className={inputClass} autoComplete="street-address" {...register("street")} />
              </Field>
            </div>
            <Field label="Code postal" error={errors.postal_code?.message}>
              <input className={inputClass} autoComplete="postal-code" {...register("postal_code", { validate: addressRequired })} />
            </Field>
            <div className="sm:col-span-3">
              <Field label="Ville" error={errors.city?.message}>
                <input className={inputClass} autoComplete="address-level2" {...register("city", { validate: addressRequired })} />
              </Field>
            </div>
            <div className="sm:col-span-4">
              <Field label="Pays" error={errors.country?.message}>
                <input className={inputClass} autoComplete="country-name" {...register("country", { validate: addressRequired })} />
              </Field>
            </div>
          </div>
        </fieldset>

        {save.isError && <Alert>{getApiErrorMessage(save.error, "Impossible d'enregistrer le profil.")}</Alert>}

        <div className="flex flex-wrap gap-2 justify-end">
          <Button variant="secondary" onClick={onDone} disabled={save.isPending}>
            Annuler
          </Button>
          <Button type="submit" loading={save.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Card>
  );
};

/** Onglet « Profil » : informations personnelles (lecture / édition). */
const ProfileMain = () => {
  const { data: profile, isLoading, isError, refetch } = useProfil();
  const [editing, setEditing] = useState(false);

  if (isLoading) return <LoadingState label="Chargement du profil…" />;

  if (isError || !profile) {
    return (
      <div className="w-full max-w-2xl">
        <EmptyState
          title="Profil introuvable"
          description="Votre profil n'a pas pu être chargé, ou n'est pas encore créé."
          icon={<UserRound className="w-8 h-8" />}
          action={{ label: "Créer mon profil", to: "/profile-benevole/create" }}
        />
        <div className="text-center mt-3">
          <Button variant="ghost" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      </div>
    );
  }

  const address = profile.address;
  const addressLine = [
    [address?.num, address?.street].filter(Boolean).join(" "),
    [address?.postal_code, address?.city].filter(Boolean).join(" "),
    address?.country,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="w-full max-w-2xl">
      <SectionHeader
        as="h2"
        title="Informations personnelles"
        actions={
          <>
            <Link to="/parametres" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <Settings className="w-4 h-4" aria-hidden="true" />
              Paramètres du compte
            </Link>
            {!editing && (
              <Button size="sm" icon={<Pencil className="w-4 h-4" aria-hidden="true" />} onClick={() => setEditing(true)}>
                Modifier
              </Button>
            )}
          </>
        }
      />

      {editing ? (
        <ProfileEditor profile={profile} onDone={() => setEditing(false)} />
      ) : (
        <Card elevated>
          <div className="flex items-center gap-4 mb-5">
            <Avatar url={profile.profil_picture} first={profile.first_name} last={profile.last_name} />
            <p className="text-lg font-semibold text-ink break-words min-w-0">
              {profile.first_name} {profile.last_name}
            </p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Info label="Téléphone" value={profile.phone_number} />
            <Info label="Adresse" value={addressLine} />
            <div className="sm:col-span-2">
              <dt className="text-xs text-ink-subtle">À propos de vous</dt>
              <dd className="text-sm text-ink whitespace-pre-line break-words">{profile.description || "Non renseigné"}</dd>
            </div>
          </dl>
        </Card>
      )}
    </div>
  );
};

export default ProfileMain;
