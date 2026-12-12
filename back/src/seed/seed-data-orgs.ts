/** Associations fictives de la seed de recette (clés de propriétaires : `seed-personas.ts`). */

export interface OrgSpec {
  key: string;
  name: string;
  city: number;
  domains: string[];
  owner: string;
  managers: string[];
  description: string;
  /** verified | unverified | suspended | archived | sparse */
  state: 'verified' | 'unverified' | 'suspended' | 'archived' | 'sparse';
  logo: boolean;
  cover: boolean;
}

/** Associations fictives (15). Les propriétaires sont des clés de comptes (`users.ts`). */
export const ORGS: OrgSpec[] = [
  {
    key: 'entraide',
    name: 'Entraide Alimentaire Lyonnaise',
    city: 0,
    domains: ['Caritatif', 'Social'],
    owner: 'camille.martin',
    managers: ['lea.lefebvre', 'hugo.michel'],
    description:
      'Collecte, tri et distribution de denrées pour les familles du Grand Lyon. Nous organisons chaque mois des collectes en magasin et des distributions solidaires.',
    state: 'verified',
    logo: true,
    cover: true,
  },
  {
    key: 'jardins',
    name: 'Les Jardins Partagés du Vieux-Lille',
    city: 6,
    domains: ['Environnement', 'Social'],
    owner: 'julien.bernard',
    managers: ['manon.garcia'],
    description:
      'Jardins collectifs, ateliers de compostage et chantiers nature ouverts à toutes et tous.',
    state: 'verified',
    logo: true,
    cover: false,
  },
  {
    key: 'courir',
    name: 'Courir Ensemble Nantes',
    city: 9,
    domains: ['Sport', 'Santé'],
    owner: 'sophie.dubois',
    managers: ['lucas.david', 'chloe.bertrand'],
    description:
      'Courses solidaires et sport santé. Nous recrutons des signaleurs, ravitailleurs et secouristes pour nos épreuves.',
    state: 'verified',
    logo: true,
    cover: true,
  },
  {
    key: 'festival',
    name: 'Festival des Arts de Rue de Montreuil',
    city: 4,
    domains: ['Culture'],
    owner: 'nicolas.thomas',
    managers: ['louis.roux'],
    description:
      'Un festival gratuit d’arts de rue chaque printemps, et des scènes ouvertes toute l’année.',
    state: 'verified',
    logo: true,
    cover: true,
  },
  {
    key: 'littoral',
    name: 'Littoral Propre Méditerranée',
    city: 5,
    domains: ['Environnement'],
    owner: 'claire.robert',
    managers: [],
    description:
      'Ramassages de déchets sur les plages et calanques, sensibilisation des scolaires.',
    state: 'verified',
    logo: false,
    cover: true,
  },
  {
    key: 'maraude',
    name: 'Maraude Solidaire Bordelaise',
    city: 8,
    domains: ['Social', 'Humanitaire'],
    owner: 'mathieu.richard',
    managers: ['sarah.vincent'],
    description:
      'Maraudes nocturnes, distribution de repas chauds et de kits d’hygiène.',
    state: 'verified',
    logo: true,
    cover: false,
  },
  {
    key: 'soutien',
    name: 'Soutien Scolaire Toulousain',
    city: 11,
    domains: ['Éducation', 'Social'],
    owner: 'isabelle.petit',
    managers: [],
    description: 'Aide aux devoirs et ateliers de lecture pour les collégiens.',
    state: 'unverified',
    logo: false,
    cover: false,
  },
  {
    key: 'refuge',
    name: 'Refuge des Quatre Pattes',
    city: 13,
    domains: ['Protection animale'],
    owner: 'antoine.durand',
    managers: ['maxime.fournier'],
    description:
      'Refuge associatif : promenades, soins, journées portes ouvertes et collectes de croquettes.',
    state: 'verified',
    logo: true,
    cover: true,
  },
  {
    key: 'vélo',
    name: 'Atelier Vélo Solidaire Rennais',
    city: 10,
    domains: ['Environnement', 'Social'],
    owner: 'nathalie.leroy',
    managers: [],
    description: 'Réparation de vélos à prix libre et bourses aux vélos.',
    state: 'unverified',
    logo: true,
    cover: false,
  },
  {
    key: 'seniors',
    name: 'Lien Seniors Strasbourg',
    city: 12,
    domains: ['Social', 'Santé'],
    owner: 'pierre.moreau',
    managers: ['lea.lefebvre'],
    description:
      'Visites de convivialité, après-midi jeux et sorties pour les personnes âgées isolées.',
    state: 'verified',
    logo: false,
    cover: false,
  },
  {
    key: 'montagne',
    name: 'Montagne Pour Tous Annecy',
    city: 14,
    domains: ['Sport', 'Environnement'],
    owner: 'emilie.simon',
    managers: [],
    description: 'Sorties montagne adaptées et entretien des sentiers.',
    state: 'unverified',
    logo: true,
    cover: true,
  },
  {
    key: 'concerts',
    name: 'Concerts Solidaires de Grenoble',
    city: 13,
    domains: ['Culture', 'Caritatif'],
    owner: 'camille.martin',
    managers: ['hugo.michel'],
    description: 'Concerts au profit d’associations locales.',
    state: 'verified',
    logo: true,
    cover: false,
  },
  {
    key: 'banque',
    name: 'Collectif Croix-Rousse Solidaire',
    city: 0,
    domains: ['Caritatif'],
    owner: 'thomas.laurent',
    managers: [],
    description:
      'Collectif de quartier : épicerie solidaire et repas partagés.',
    state: 'suspended',
    logo: false,
    cover: false,
  },
  {
    key: 'theatre',
    name: 'Théâtre Amateur de Tours',
    city: 19,
    domains: ['Culture'],
    owner: 'julien.bernard',
    managers: [],
    description: 'Troupe amateur ayant cessé ses activités.',
    state: 'archived',
    logo: false,
    cover: false,
  },
  {
    key: 'nouvelle',
    name: 'Repair Café Brestois',
    city: 20,
    domains: ['Environnement'],
    owner: 'sophie.dubois',
    managers: [],
    description: 'Association en cours de création.',
    state: 'sparse',
    logo: false,
    cover: false,
  },
];
