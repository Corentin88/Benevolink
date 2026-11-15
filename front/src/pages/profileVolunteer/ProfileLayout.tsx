import { NavLink, Outlet } from "react-router";

const ProfileLayout = () => {
    return (

        <div>

            <div className="join flex items-center justify-center font-semibold md: py-10">
                <NavLink to="ProfileMain" end className={({ isActive }) => `btn join-item ${  isActive ? "btn-success text-black" : "btn-neutral"}` }>  PROFIL </NavLink>
                <NavLink to="ProfileSkills"  className={({ isActive }) => `btn join-item ${  isActive ? "btn-success text-black" : "btn-neutral"}` }>  COMPÉTENCES</NavLink>
                <NavLink to="ProfileHistory"  className={({ isActive }) => `btn join-item ${  isActive ? "btn-success text-black" : "btn-neutral"}` }>  HISTORIQUE</NavLink>
            </div>

            <div className="flex justify-center">
                <Outlet />
            </div>

        </div>
        )
    }

    export default ProfileLayout;
