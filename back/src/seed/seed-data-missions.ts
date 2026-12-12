/** Modèles de missions et intitulés d’événements FICTIFS, par domaine principal. */

export interface TaskTemplate {
  name: string;
  description: string;
  category: string;
  skills: string[];
}

/** Modèles de missions par domaine principal de l'événement. */
export const TASKS_BY_DOMAIN: Record<string, TaskTemplate[]> = {
  Caritatif: [
    {
      name: 'Collecte en magasin',
      description:
        'Accueillir les clients à l’entrée du magasin, présenter la collecte et recevoir les dons.',
      category: 'Collecte et distribution',
      skills: ['Accueil du public'],
    },
    {
      name: 'Tri des denrées',
      description:
        'Trier les produits par famille, vérifier les dates et préparer les cartons.',
      category: 'Collecte et distribution',
      skills: ['Tri et inventaire', 'Hygiène alimentaire'],
    },
    {
      name: 'Distribution des colis',
      description:
        'Remettre les colis aux familles inscrites, avec bienveillance et discrétion.',
      category: 'Service',
      skills: ['Écoute active'],
    },
    {
      name: 'Chauffeur camionnette',
      description: 'Acheminer les denrées entre les magasins et l’entrepôt.',
      category: 'Transport',
      skills: ['Permis B'],
    },
  ],
  Social: [
    {
      name: 'Accueil des participants',
      description: 'Accueillir, orienter et informer les participants.',
      category: 'Accueil et information',
      skills: ['Accueil du public'],
    },
    {
      name: 'Service du repas',
      description: 'Servir le repas partagé et assurer le réassort.',
      category: 'Service',
      skills: ['Service en salle'],
    },
    {
      name: 'Préparation en cuisine',
      description: 'Éplucher, cuisiner et dresser avec l’équipe cuisine.',
      category: 'Restauration',
      skills: ['Cuisine collective', 'Hygiène alimentaire'],
    },
    {
      name: 'Animation jeux',
      description: 'Proposer et animer des jeux de société.',
      category: 'Animation',
      skills: ['Jeux et activités seniors'],
    },
  ],
  Environnement: [
    {
      name: 'Ramassage de déchets',
      description:
        'Ramasser et trier les déchets sur la zone attribuée (gants et sacs fournis).',
      category: 'Nettoyage',
      skills: [],
    },
    {
      name: 'Atelier compostage',
      description: 'Animer un stand de démonstration du compostage.',
      category: 'Animation',
      skills: ['Jardinage'],
    },
    {
      name: 'Pesée et tri final',
      description: 'Peser les sacs collectés et tenir le registre.',
      category: 'Logistique',
      skills: ['Tableur', 'Tri et inventaire'],
    },
    {
      name: 'Photos de l’opération',
      description: 'Photographier l’opération pour le bilan et les réseaux.',
      category: 'Photographie et vidéo',
      skills: ['Photographie'],
    },
  ],
  Sport: [
    {
      name: 'Signaleur sur le parcours',
      description:
        'Sécuriser un carrefour du parcours et orienter les coureurs.',
      category: 'Securité',
      skills: ['Gestion de foule'],
    },
    {
      name: 'Ravitaillement',
      description: 'Préparer et tenir un point de ravitaillement.',
      category: 'Buvette',
      skills: ['Hygiène alimentaire'],
    },
    {
      name: 'Remise des dossards',
      description: 'Remettre les dossards et vérifier les inscriptions.',
      category: 'Accueil et information',
      skills: ['Accueil du public', 'Tableur'],
    },
    {
      name: 'Poste de secours',
      description: 'Renforcer l’équipe de secours (PSC1 demandé).',
      category: 'Securité',
      skills: ['Premiers secours (PSC1)'],
    },
  ],
  Culture: [
    {
      name: 'Montage de la scène',
      description:
        'Monter la scène, les barnums et l’éclairage avec l’équipe technique.',
      category: 'Montage et installation',
      skills: ['Manutention', 'Électricité de base'],
    },
    {
      name: 'Tenue de la buvette',
      description: 'Servir les boissons et tenir la caisse.',
      category: 'Buvette',
      skills: ['Tenue de caisse', 'Hygiène alimentaire'],
    },
    {
      name: 'Billetterie et accueil',
      description: 'Contrôler les billets et orienter le public.',
      category: 'Accueil et information',
      skills: ['Accueil du public', 'Anglais courant'],
    },
    {
      name: 'Régie son',
      description: 'Assister l’ingénieur son pendant les concerts.',
      category: 'Animation',
      skills: ['Sonorisation'],
    },
    {
      name: 'Communication en direct',
      description: 'Publier photos et stories pendant l’événement.',
      category: 'Communication',
      skills: ['Réseaux sociaux', 'Photographie'],
    },
  ],
  Humanitaire: [
    {
      name: 'Préparation des kits',
      description: 'Composer les kits d’hygiène et les sacs de couchage.',
      category: 'Logistique',
      skills: ['Tri et inventaire'],
    },
    {
      name: 'Maraude de nuit',
      description: 'Aller à la rencontre des personnes à la rue, en binôme.',
      category: 'Service',
      skills: ['Écoute active'],
    },
  ],
  Santé: [
    {
      name: 'Stand prévention',
      description: 'Tenir un stand d’information santé.',
      category: 'Accueil et information',
      skills: ['Accueil du public'],
    },
    {
      name: 'Accompagnement des participants',
      description: 'Accompagner les participants à mobilité réduite.',
      category: 'Service',
      skills: ['Écoute active'],
    },
  ],
  Éducation: [
    {
      name: 'Aide aux devoirs',
      description: 'Accompagner un petit groupe de collégiens.',
      category: 'Animation',
      skills: ['Rédaction'],
    },
    {
      name: 'Atelier lecture',
      description: 'Lire des albums et animer un échange.',
      category: 'Animation',
      skills: ['Animation enfants (BAFA)'],
    },
  ],
  'Protection animale': [
    {
      name: 'Promenade des chiens',
      description:
        'Promener les chiens du refuge (consignes données sur place).',
      category: 'Service',
      skills: [],
    },
    {
      name: 'Nettoyage des boxes',
      description: 'Nettoyer et désinfecter les boxes.',
      category: 'Nettoyage',
      skills: [],
    },
    {
      name: 'Accueil portes ouvertes',
      description: 'Présenter le refuge aux visiteurs et aux adoptants.',
      category: 'Accueil et information',
      skills: ['Accueil du public'],
    },
  ],
};

/** Gabarits d'intitulés d'événement par domaine principal. */
export const EVENT_TITLES: Record<string, string[]> = {
  Caritatif: [
    'Grande collecte d’hiver',
    'Collecte nationale',
    'Distribution solidaire',
    'Journée anti-gaspi',
    'Collecte de jouets',
  ],
  Social: [
    'Repas partagé de quartier',
    'Après-midi jeux',
    'Fête des voisins solidaire',
    'Goûter intergénérationnel',
  ],
  Environnement: [
    'Nettoyage des berges',
    'Opération plage propre',
    'Chantier nature',
    'Fête du compost',
    'Bourse aux vélos',
  ],
  Sport: [
    'Course solidaire 10 km',
    'Trail des collines',
    'Marche santé',
    'Semi-marathon caritatif',
  ],
  Culture: [
    'Festival de printemps',
    'Concert de soutien',
    'Nuit des arts de rue',
    'Scène ouverte',
  ],
  Humanitaire: ['Maraude de soirée', 'Préparation des kits hiver'],
  Santé: ['Journée prévention santé', 'Marche rose'],
  Éducation: ['Stage de soutien scolaire', 'Atelier lecture'],
  'Protection animale': ['Portes ouvertes du refuge', 'Collecte de croquettes'],
};
