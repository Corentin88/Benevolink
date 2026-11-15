import { Link } from "react-router";
import { Pencil, Trash2 } from "lucide-react";
import { GoOrganization } from "react-icons/go";
import { getDomainStyle } from "../config/DomainStyle";
import type { Club } from "../interfaces/Club";

interface ClubCardProps {
  club: Club;
  onDelete: (clubId: number) => void;
}

const ClubCard = ({ club, onDelete }: ClubCardProps) => {
  return (
    <div className="  bg-white  rounded-lg shadow-md overflow-hidden hover:shadow-xl transition-shadow duration-300  hover:scale-103">
      {/* Image cliquable */}
      <Link to={`/Club/${club.id}`} className="block">
        <div className="h-48 bg-gray-200 overflow-hidden">
          <img
            src={club.medias[0].url}
            alt={club.medias[0].title || club.name}
            className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
          />
        </div>
      </Link>

      {/* Contenu */}
      <div className="p-2">
        {/* Nom cliquable */}
        <Link to={`/Club/${club.id}`} className="block group">
          <h3 className="text-xl text-center font-bold text-black mb-2 group-hover:text-green-600 transition line-clamp-2">
            {club.name}
          </h3>
        </Link>

        {/* Adresse - Cachée sur mobile */}
        <p className="hidden md:flex text-sm text-gray-600 mb-2 items-start gap-1">
          <span className="mt-0.5">
            <GoOrganization />
          </span>
          <span className="line-clamp-2">
            {club.address.num} {club.address.street}, {club.address.city}
          </span>
        </p>

        {/* Domaines - Cachés sur mobile , affiche "Autre" si aucun domaine */}
        <div className="hidden md:flex flex-wrap gap-2 mb-2">
          {club.domains.length > 0 ? (
            club.domains.map((domain) => (
              <span
                key={domain}
                className={`text-xs font-semibold px-2 py-1 rounded ${getDomainStyle(domain)}`}
              >
                {domain}
              </span>
            ))
          ) : (
            <span className={`text-xs font-semibold px-2 py-1 rounded ${getDomainStyle("Autre")}`}>
              Autre
            </span>
          )}
        </div>

        {/* Boutons d'action */}
        <div className="flex gap-2 mt-1 ">

          <button
            onClick={() => onDelete(club.id)}
            className="flex-1 flex items-center justify-center gap-2 shadow-lg bg-red-500 text-white px-4 py-2 rounded-md hover:bg-red-600 transition text-sm font-medium"
          >
            <Trash2 className="w-4 h-4" />
            <span className="sm:inline">Supprimer</span>
          </button>
          <Link
            to={`/Club/${club.id}/edit`}
            className="flex-1 flex items-center justify-center gap-2 shadow-lg bg-white text-black px-4 py-2 rounded-md hover:bg-black hover:text-white transition text-sm font-medium"
          >
            <Pencil className="w-4 h-4" />
            <span className="sm:inline">Modifier</span>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default ClubCard;
