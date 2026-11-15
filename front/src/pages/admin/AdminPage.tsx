import { Link, Navigate } from "react-router";
import { FaAtlas, FaDatabase, FaUserAlt } from "react-icons/fa";
import { useState } from "react";
import DomainsPage from "../admin/components/domains/DomainsPage";
import { useAuthStore } from "../../store/auth.store";
import UsersPage from "../admin/components/users/UsersPage";

const menuItems = [
  {
    id: "domains",
    label: "Domaines",
    icon: <FaAtlas />,
    tooltip: "Gérer les domaines",
  },
  {
    id: "users",
    label: "Utilisateurs",
    icon: <FaUserAlt />,
    tooltip: "Gérer les utilisateurs",
  },
];

const AdminPage = () => {
  const user = useAuthStore((state) => state.user);

  if (user?.role !== "admin") {
    return <Navigate to={`/404`} />;
  }
  const [activeSection, setActiveSection] = useState("users");
  const renderContent = () => {
    switch (activeSection) {
      case "domains":
        return <DomainsPage />;
      case "users":
        return <UsersPage />;
      default:
        return <div>Domains</div>;
    }
  };
  return (
    <>
      <div className="drawer lg:drawer-open ">
        <input id="my-drawer-4" type="checkbox" className="drawer-toggle" />
        <div className="drawer-content w-full">
          {/* Navbar */}
          <nav className="navbar w-full bg-gray-800 ">
            <label
              htmlFor="my-drawer-4"
              aria-label="open sidebar"
              className="btn btn-square btn-ghost"
            >
              {/* Sidebar toggle icon */}
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeWidth="2"
                fill="none"
                stroke="currentColor"
                className="my-1.5 inline-block size-4"
              >
                <path d="M4 4m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z"></path>
                <path d="M9 4v16"></path>
                <path d="M14 10l2 2l-2 2"></path>
              </svg>
            </label>
            <div className="px-4">Dashboard Admin</div>
          </nav>
          {/* Page content here */}
          <div className="p-4 text-gray-800">{renderContent()}</div>
        </div>

        <div className="drawer-side is-drawer-close:overflow-visible mt-16 sm:mt-0">
          <label
            htmlFor="my-drawer-4"
            aria-label="close sidebar"
            className="drawer-overlay"
          ></label>
          <div className="flex min-h-full flex-col items-start bg-gray-800 is-drawer-close:w-14 is-drawer-open:w-64">
            {/* Sidebar content here */}
            <ul className="menu w-full grow sm:mt-15">
              <li>
                <Link
                  to="http://localhost/"
                  target="_blank"
                  className="is-drawer-close:tooltip is-drawer-close:tooltip-right"
                  data-tip="Bénévolink"
                >
                  {/* Home icon */}
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeWidth="2"
                    fill="none"
                    stroke="currentColor"
                    className="my-1.5 inline-block size-4"
                  >
                    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"></path>
                    <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                  </svg>
                  <span className="is-drawer-close:hidden">
                    Homepage Bénévolink
                  </span>
                </Link>
              </li>

              {/* List item */}
              <li>
                <Link
                  to="http://localhost:8081/index.php"
                  target="_blank"
                  className="is-drawer-close:tooltip is-drawer-close:tooltip-right"
                  data-tip="Base de données"
                >
                  {/* Settings icon */}
                  <FaDatabase />
                  <span className="is-drawer-close:hidden">
                    Base de données
                  </span>
                </Link>
              </li>
              {/* List item */}
              {menuItems.map((item) => (
                <li key={item.id}>
                  <button
                    onClick={() => setActiveSection(item.id)}
                    className={`is-drawer-close:tooltip is-drawer-close:tooltip-right ${activeSection === item.id ? "active" : ""}`}
                    data-tip={item.tooltip}
                  >
                    {item.icon}
                    <span className="is-drawer-close:hidden">{item.label}</span>
                  </button>
                </li>
              ))}

            </ul>
          </div>
        </div>
      </div>
    </>
  );
};

export default AdminPage;
