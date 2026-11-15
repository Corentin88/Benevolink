import { Menu, UserRoundPen, CircleUser } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuthStore } from "../store/auth.store";
import { useLogout, useRefreshToken } from "../services/hooks/use-auth.service";
import { useLocation } from "react-router";
import useScrollDirection from "../services/hooks/use-scrolldirection";

const NavigationBar = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openEvents, setOpenEvents] = useState(false);
  const [openProfile, setOpenProfile] = useState(false);
  const scrollDirection = useScrollDirection();

  const closeMenus = () => {
    setMobileOpen(false);
    setOpenEvents(false);
    setOpenProfile(false);
  };
  const accessToken = useAuthStore((state) => {
    return state.accessToken;
  });
  const { refetch, isLoading, isError } = useRefreshToken();


  useEffect(() => {
    if (!!accessToken && !isLoading) {
      refetch(); // déclenche le rafraîchissement
    }
  }, [accessToken]);

  const location = useLocation();

  useEffect(() => {
    closeMenus();
  }, [location]);
  useEffect(() => {
    if (scrollDirection === "down") {
      closeMenus();
    }
  }, [scrollDirection]);
  const { user } = useAuthStore();
  const { mutate: logout } = useLogout();

  // const role = user?.role ?? "guest";

  const logoutHandler = () => logout();

  // Pendant le rafraîchissement, on affiche un loader
  if (isLoading) {
    return <div>Chargement...</div>;
  }
  // Si le token est invalide ou qu'il n'y a toujours pas de token après refresh
  if (isError || !accessToken) {
  }

  function ProfileDropdown({ logout }: { logout: () => void }) {
    return (
      <div className="dropdown dropdown-end">
        <label
          data-cy="profile-dropdown"
          tabIndex={0}
          className="btn btn-ghost btn-circle"
        >
          <CircleUser />
        </label>

        <div className="menu dropdown-content bg-navbarFond/70 rounded-box mt-3 w-56 p-3 shadow">
          <Link
            to="/Profile-benevole/ProfileMain"
            className="btn btn-neutral w-full"
          >
            Mon profil
          </Link>

          <button
            data-cy="logout-button"
            className="btn btn-error w-full"
            onClick={logout}
          >
            Déconnexion
          </button>
        </div>
      </div>
    );
  }

  function EventDropdown() {
    return (
      <div className="dropdown dropdown-end">
        <label tabIndex={0} className="btn btn-ghost">
          Événements
        </label>

        <div className="menu dropdown-content bg-navbarFond/70 rounded-box mt-3 w-56 p-3 shadow">
          <Link
            to="/Event/create"
            className="btn btn-neutral w-full"
            onClick={closeMenus}
          >
            Créer un événement
          </Link>

          <Link to="/" className="btn btn-neutral w-full">
            Mes événements créés
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className={`
    navbar bg-navbarFond/70 text-black shadow-md h-14 w-full
    fixed top-0 left-0 right-0 z-50
    transition-transform duration-300 ease-in-out rounded-2xl sm:rounded-none
    ${scrollDirection === "down" ? "-translate-y-full" : "translate-y-0"}
  `}
      >
        <div className="navbar-start">
          <Link to="/" className="btn btn-ghost text-lg font-bold">
            Bénévolink
          </Link>
        </div>

        <div className="navbar-center">
          <img
            src="/logo.png"
            alt="Logo"
            className="h-20 w-auto object-contain"
          />
        </div>

        {/* DESKTOP */}
        <div className="navbar-end gap-2">
          {!user?.role && (
            <div className="hidden lg:flex gap-2">
              <Link to="/Choose-signup" className="btn btn-ghost" data-cy="signup-button">
                <UserRoundPen /> Inscription
              </Link>

              <Link
                to="/login"
                data-cy="login-button"
                className="btn btn-ghost"
              >
                <CircleUser /> Se connecter
              </Link>
            </div>
          )}

          {user?.role === "volunteer" && (
            <div className="hidden lg:flex gap-2">
              <Link
                to="/Profile-benevole/ProfileHistory"
                className="btn btn-ghost"
              >
                Mes événements
              </Link>

              <ProfileDropdown logout={logoutHandler} />
            </div>
          )}

          {user?.role === "organisator" && (
            <div className="hidden lg:flex gap-2">
              <EventDropdown />

              <ProfileDropdown logout={logoutHandler} />
            </div>
          )}

          {/* MOBILE MENU */}
          <button
            className="btn btn-ghost btn-circle lg:hidden"
            onClick={() => setMobileOpen((prev) => !prev)}
            id="mobile-menu-button"
          >
            <Menu />
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="fixed top-16 inset-x-0 bg-navbarFond/70 z-40 p-4 space-y-2 lg:hidden rounded-2xl sm:rounded-none">
          {!user?.role && (
            <>
              <Link to="/Choose-signup" className="btn btn-neutral w-full">
                Inscription
              </Link>

              <Link to="/login" className="btn btn-neutral w-full">
                Connexion
              </Link>
            </>
          )}

          {user?.role === "volunteer" && (
            <>
              <Link
                to="/Profile-benevole/ProfileHistory"
                className="btn btn-neutral w-full"
              >
                Mes événements
              </Link>

              <button
                className="btn btn-neutral w-full flex justify-between"
                onClick={() => setOpenProfile((prev) => !prev)}
              >
                Profil
                <span>{openProfile ? "▲" : "▼"}</span>
              </button>

              {openProfile && (
                <div className="pl-4 space-y-1">
                  <Link
                    to="/Profile-benevole/ProfileMain"
                    className="btn btn-neutral w-full"
                  >
                    Mon profil
                  </Link>

                  <button
                    className="btn btn-error w-full"
                    onClick={logoutHandler}
                  >
                    Déconnexion
                  </button>
                </div>
              )}
            </>
          )}

          {user?.role === "organisator" && (
            <>
              <button
                className="btn btn-neutral w-full flex justify-between"
                onClick={() => setOpenEvents((prev) => !prev)}
              >
                Événements
                <span>{openEvents ? "▲" : "▼"}</span>
              </button>

              {openEvents && (
                <div className="pl-4 space-y-1">
                  <Link to="/Event/create" className="btn btn-neutral w-full">
                    Créer un événement
                  </Link>

                  <Link to="/" className="btn btn-neutral w-full">
                    Mes événements créés
                  </Link>
                </div>
              )}

              <button
                className="btn btn-neutral w-full flex justify-between"
                onClick={() => setOpenProfile((prev) => !prev)}
              >
                Profil
                <span>{openProfile ? "▲" : "▼"}</span>
              </button>

              {openProfile && (
                <div className="pl-4 space-y-1">
                  <Link
                    to="/Profile-benevole/ProfileMain"
                    className="btn btn-neutral w-full"
                  >
                    Mon profil
                  </Link>

                  <button
                    className="btn btn-error w-full"
                    onClick={logoutHandler}
                  >
                    Déconnexion
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
};

export default NavigationBar;
