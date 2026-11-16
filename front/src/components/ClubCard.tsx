import { Link } from "react-router";
import { Building2, MapPin, Pencil, Settings2, TriangleAlert } from "lucide-react";
import { getDomainStyle } from "../config/DomainStyle";
import type { MyClub } from "../interfaces/Club";
import Card from "./ui/Card";
import Badge from "./ui/Badge";
import { buttonClasses } from "./ui/button.styles";
import { ClubRoleBadge, ClubStatusBadge, ClubVerifiedBadge } from "./ClubBadges";

interface ClubCardProps {
  club: MyClub;
}

/**
 * Carte d'association de l'espace « Mes associations » — Design System Bénévolink.
 * Rôle, statut et vérification proviennent de l'API (GET /club/mine) ; l'archivage
 * se fait depuis la page de gestion.
 */
const ClubCard = ({ club }: ClubCardProps) => {
  const cover = club.medias?.[0];
  const domains = club.domains.length > 0 ? club.domains : ["Autre"];
  const clubUrl = `/club/${club.id}`;
  const suspended = club.status === "suspended";
  const address = [club.address.num, club.address.street].filter(Boolean).join(" ");

  return (
    <Card as="article" flush elevated interactive className="group flex flex-col h-full">
      {/* Visuel : lien décoratif (le titre porte le lien accessible) */}
      <Link to={clubUrl} tabIndex={-1} aria-hidden="true" className="block">
        <div className="h-44 sm:h-48 bg-brand-50 overflow-hidden">
          {cover ? (
            <img
              src={cover.url}
              alt=""
              loading="lazy"
              className="ds-motion w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-brand-600">
              <Building2 className="w-12 h-12" />
            </div>
          )}
        </div>
      </Link>

      <div className="flex flex-col gap-3 p-4 flex-1">
        <div className="flex flex-wrap gap-1.5">
          <ClubRoleBadge role={club.myRole} />
          <ClubStatusBadge status={club.status} />
          {club.verification === "verified" && <ClubVerifiedBadge />}
        </div>

        <h3 className="text-lg font-bold text-ink leading-snug line-clamp-2">
          <Link
            to={clubUrl}
            className="rounded-md hover:text-brand-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {club.name}
          </Link>
        </h3>

        {suspended && club.suspension_reason && (
          <p className="flex items-start gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <span className="font-semibold">Motif de suspension :</span> {club.suspension_reason}
            </span>
          </p>
        )}

        <p className="flex items-start gap-1.5 text-sm text-ink-muted">
          <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-brand-600" aria-hidden="true" />
          <span className="line-clamp-2">
            {address ? `${address}, ` : ""}
            {club.address.city}
          </span>
        </p>

        <ul className="flex flex-wrap gap-1.5" aria-label="Domaines">
          {domains.map((domain) => (
            <li key={domain}>
              <Badge colorClassName={getDomainStyle(domain)}>{domain}</Badge>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex gap-2 px-4 pb-4 mt-auto">
        {!suspended && (
          <Link
            to={`${clubUrl}/edit`}
            aria-label={`Modifier l'association ${club.name}`}
            className={buttonClasses({ variant: "secondary", fullWidth: true })}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Modifier
          </Link>
        )}
        <Link
          to={`${clubUrl}/gestion`}
          aria-label={`Gérer l'association ${club.name}`}
          className={buttonClasses({ variant: "primary", fullWidth: true })}
        >
          <Settings2 className="w-4 h-4" aria-hidden="true" />
          Gérer
        </Link>
      </div>
    </Card>
  );
};

export default ClubCard;
