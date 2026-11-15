import { useForm } from "react-hook-form";
import ProfilForm from "../components/Profilform";
import { ProfileApi } from "../services/api/Profile.api";
import { useEffect } from "react";
import { useNavigate } from "react-router";

interface ProfileFormValues {
  profil: {
    first_name: string;
    last_name: string;
    phone_number: string;
    description: string;
    profil_picture: string;
    address: {
      num: string;
      street: string;
      city: string;
      postal_code : string;
      country : string
    };
  };
}



const ProfilePage = () => {

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<ProfileFormValues>();

  const navigate = useNavigate();

  useEffect(() => {

    const loadProfile = async () => {

      try {

        const profile = await ProfileApi.getMyProfile();

        setValue("profil.first_name", profile.first_name);
        setValue("profil.last_name", profile.last_name);
        setValue("profil.phone_number", profile.phone_number);
        setValue("profil.description", profile.description);
        setValue("profil.profil_picture", profile.profil_picture);
        setValue("profil.address.num" , profile.address?.num);
        setValue("profil.address.street", profile.address?.street);
        setValue("profil.address.city", profile.address?.city);
        setValue("profil.address.postal_code", profile.address?.postal_code);
        setValue("profil.address.country", profile.address?.country);

      } catch {
        // Pas encore de profil : le formulaire reste vide
      }

    };

    loadProfile();

  }, [setValue]);


  const onSubmit = async (data: ProfileFormValues) => {
    try {

      await ProfileApi.updateProfile(data.profil);

    } catch {

      await ProfileApi.createProfile(data.profil);

    }

    navigate("/Profile-benevole/ProfileMain"); // redirection
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>

      <ProfilForm
        register={register}
        setValue={setValue}
        errors={errors}
        requireIdentity={true}
      />



<button
    type="submit"
    className="btn btn-neutral w-full mt-4"
  >
    ENREGISTRER
  </button>

    </form>
  );
};

export default ProfilePage;
