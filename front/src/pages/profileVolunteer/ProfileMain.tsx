import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ProfileApi } from "../../services/api/Profile.api";
import type { Profil } from "../../interfaces/Profil";

const ProfileMain = () => {

  const [profile, setProfile] = useState<Profil | null>(null);
  const [loading, setLoading] = useState(true);

  const [notifications] = useState([
    { id: 1, message: "Nouvelle candidature" },
    { id: 2, message: "Événement validé" }
  ]);

  const loadProfile = async () => {
    try {
      const data = await ProfileApi.getMyProfile();
      setProfile(data);
    } catch (error) {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center mt-10">
        <span className="loading loading-spinner loading-lg"></span>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex justify-center mt-10">
        <Link to="/Profile-benevole/create" className="btn btn-neutral">
          CREER MON PROFIL
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="indicator">

        {notifications.length > 0 && (
          <span className="indicator-item badge badge-secondary">
            {notifications.length}
          </span>
        )}

        <button className="btn rounded-xl btn-neutral">
          <Bell color="#fff" />
        </button>

      </div>

      <div className="w-full max-w-md mx-auto space-y-4 mt-8">
        <div className="card-body bg-stone-200 rounded-xl
    overflow-y-auto">

          <div className="flex justify-between items-start">

            <img className="flex gap-2 w-20 h-20 rounded-full"
              src={profile.profil_picture}
            />

            <Link
              to={`/Profile-benevole/create`}
              className="btn btn-neutral mt-5 mr-2"
            >
              MODIFIER
            </Link>

          </div>

          <ul>
            <div className="mt-4 space-y-2 text-sm text-black">
              <div className="flex gap-2">
                <span className="font-bold">NOM:</span>
                <span>{profile.last_name}</span>
              </div>

              <div className="flex gap-2">
                <span className="font-bold">PRENOM:</span>
                <span>{profile.first_name}</span>
              </div>

              <div className="flex gap-2">
                <span className="font-bold">TELEPHONE:</span>
                <span>{profile.phone_number}</span>
              </div>

              <div className="flex gap-2">
                <span className="font-bold">VILLE:</span>
                <span>{profile.address?.city}</span>
              </div>

              <h2 className="card-title pt-4 text-black font-bold">
                A PROPOS DE VOUS
              </h2>
            </div>

          </ul>
          <div className="bg-stone-200 rounded-xl shadow-md w-[400px] mx-auto p-4 space-y-4 mt-8">

            <p className="card-body text-center text-black break-all whitespace-pre-line min-h-[120px]
    flex items-center justify-center w-full sm:w-[400px] mx-auto">
              {profile.description}
            </p>

          </div>

        </div>

        <button className="btn btn-neutral flex items-center justify-center font-semibold">
          VOIR LES COMMENTAIRES
        </button>

      </div>
    </div>
  )

}

export default ProfileMain;
