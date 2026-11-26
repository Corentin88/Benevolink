/** Comptes de démonstration à rôle précis (scénarios du rapport). */

export interface Persona {
  key: string;
  roles: string[];
  scenario: string;
  verified?: boolean;
  city?: number;
}

/** Comptes à rôle précis (scénarios du rapport). */
export const PERSONAS: Persona[] = [
  {
    key: 'camille.martin',
    roles: [
      'propriétaire Entraide Alimentaire Lyonnaise',
      'propriétaire Concerts Solidaires de Grenoble',
    ],
    scenario:
      'Espace organisateur complet : candidatures à décider, présences, évaluations à faire, salon, réputation.',
    city: 0,
  },
  {
    key: 'julien.bernard',
    roles: [
      'propriétaire Jardins Partagés du Vieux-Lille',
      'propriétaire Théâtre Amateur de Tours (archivée)',
    ],
    scenario:
      'Association archivée (réactivation), signalements reçus dans le salon.',
    city: 6,
  },
  {
    key: 'sophie.dubois',
    roles: [
      'propriétaire Courir Ensemble Nantes',
      'propriétaire Repair Café Brestois (profil incomplet)',
    ],
    scenario:
      'Événement sportif en cours aujourd’hui, pointage en direct, compléter une association vide.',
    city: 9,
  },
  {
    key: 'nicolas.thomas',
    roles: ['propriétaire Festival des Arts de Rue'],
    scenario:
      'Festival à venir avec galerie, report d’un créneau (reconfirmations en attente).',
    city: 4,
  },
  {
    key: 'claire.robert',
    roles: ['propriétaire Littoral Propre Méditerranée', 'bénévole'],
    scenario: 'Compte multi-activités : organise et participe ailleurs.',
    city: 5,
  },
  {
    key: 'mathieu.richard',
    roles: ['propriétaire Maraude Solidaire Bordelaise'],
    scenario:
      'Exclusion d’un bénévole (principal), désistements tardifs à examiner.',
    city: 8,
  },
  {
    key: 'isabelle.petit',
    roles: ['propriétaire Soutien Scolaire Toulousain (non vérifiée)'],
    scenario: 'Association non vérifiée, brouillons à publier.',
    city: 11,
  },
  {
    key: 'antoine.durand',
    roles: ['propriétaire Refuge des Quatre Pattes'],
    scenario: 'Événements complets et liste d’attente, propositions de place.',
    city: 13,
  },
  {
    key: 'nathalie.leroy',
    roles: ['propriétaire Atelier Vélo Solidaire (non vérifiée)'],
    scenario: 'Petite association sans couverture, événements hors carte.',
    city: 10,
  },
  {
    key: 'pierre.moreau',
    roles: ['propriétaire Lien Seniors Strasbourg'],
    scenario: 'Transfert de propriété en attente vers une gestionnaire.',
    city: 12,
  },
  {
    key: 'emilie.simon',
    roles: ['propriétaire Montagne Pour Tous (non vérifiée)'],
    scenario: 'Événements à plusieurs mois, mission après la fin publique.',
    city: 14,
  },
  {
    key: 'thomas.laurent',
    roles: ['propriétaire Collectif Croix-Rousse (suspendue)'],
    scenario: 'Association suspendue : actions bloquées, lecture seule.',
    city: 0,
  },
  {
    key: 'lea.lefebvre',
    roles: [
      'gestionnaire Entraide Alimentaire',
      'gestionnaire Lien Seniors',
      'bénévole',
    ],
    scenario:
      'Gestionnaire de deux associations ; transfert de propriété reçu (Lien Seniors).',
    city: 0,
  },
  {
    key: 'hugo.michel',
    roles: [
      'gestionnaire Entraide Alimentaire',
      'gestionnaire Concerts Solidaires',
    ],
    scenario:
      'Décisions de candidatures et modération du salon en tant que gestionnaire.',
    city: 1,
  },
  {
    key: 'manon.garcia',
    roles: ['gestionnaire Jardins Partagés', 'bénévole'],
    scenario: 'Gestionnaire qui candidate aussi comme bénévole ailleurs.',
    city: 6,
  },
  {
    key: 'lucas.david',
    roles: ['gestionnaire Courir Ensemble'],
    scenario: 'Pointage des présences, corrections.',
    city: 9,
  },
  {
    key: 'chloe.bertrand',
    roles: ['gestionnaire Courir Ensemble', 'bénévole'],
    scenario: 'Multi-activités.',
    city: 9,
  },
  {
    key: 'louis.roux',
    roles: ['gestionnaire Festival des Arts de Rue'],
    scenario: 'Équipe du festival : annonces et épinglage.',
    city: 4,
  },
  {
    key: 'sarah.vincent',
    roles: ['gestionnaire Maraude Solidaire'],
    scenario: 'Examen des désistements tardifs et justificatifs.',
    city: 8,
  },
  {
    key: 'maxime.fournier',
    roles: ['gestionnaire Refuge des Quatre Pattes'],
    scenario: 'Propositions de places libérées.',
    city: 13,
  },
  {
    key: 'ines.morel',
    roles: ['bénévole'],
    scenario:
      'Adresse e-mail NON vérifiée : candidature refusée tant que l’adresse n’est pas confirmée.',
    verified: false,
    city: 2,
  },
  {
    key: 'kevin.girard',
    roles: ['bénévole suspendu'],
    scenario:
      'Compte suspendu (7i) : connexion refusée (403 ACCOUNT_SUSPENDED) ; levée par un admin.',
    city: 2,
  },
  {
    key: 'gabriel.andre',
    roles: ['compte anonymisé'],
    scenario:
      'Compte supprimé via le service : historique conservé sans identité.',
    city: 3,
  },
  {
    key: 'alice.mercier',
    roles: ['bénévole', 'co-organisatrice'],
    scenario:
      'Co-organisatrice désignée d’un événement (missions, présences, évaluations déléguées).',
    city: 0,
  },
  {
    key: 'paul.blanc',
    roles: ['bénévole', 'organisateur principal délégué'],
    scenario:
      'Principal délégué par transfert accepté sans être membre de l’association.',
    city: 4,
  },
  {
    key: 'zoe.guerin',
    roles: ['bénévole très active'],
    scenario:
      'Karma élevé, nombreux badges (paliers), évaluations publiées et réponses.',
    city: 0,
  },
  {
    key: 'jules.boyer',
    roles: ['bénévole'],
    scenario:
      'Remplacement de dernière minute (bonus), proposition de place en attente.',
    city: 1,
  },
  {
    key: 'eva.garnier',
    roles: ['bénévole exclue'],
    scenario:
      'Exclue d’un événement : candidature refusée (403 EVENT_EXCLUDED), contestation possible.',
    city: 8,
  },
  {
    key: 'arthur.chevalier',
    roles: ['bénévole'],
    scenario:
      'Absence injustifiée (pénalité karma) et contestation du pointage.',
    city: 9,
  },
  {
    key: 'louise.francois',
    roles: ['bénévole'],
    scenario: 'Reconfirmation à donner après un report de créneau.',
    city: 4,
  },
  {
    key: 'nathan.legrand',
    roles: ['bénévole'],
    scenario:
      'Deux candidatures sur des créneaux qui se chevauchent : accepter la seconde → refus CHEVAUCHEMENT.',
    city: 0,
  },
  {
    key: 'jade.gauthier',
    roles: ['bénévole'],
    scenario: 'Désistement tardif avec justificatif (examen organisateur).',
    city: 8,
  },
  {
    key: 'adam.perrin',
    roles: ['bénévole'],
    scenario:
      'Favoris, recherches enregistrées avec alertes, lieux enregistrés.',
    city: 2,
  },
  {
    key: 'lina.robin',
    roles: ['bénévole'],
    scenario: 'Personnalisation désactivée, historique de recherche coupé.',
    city: 6,
  },
];

/** Comptes générés : prénom/nom déterministes, ville et intérêts variés. */
