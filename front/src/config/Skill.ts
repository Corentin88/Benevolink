export const Skill = {
    Accueil: "Accueil",
    Plonge: "Plonge",
    Barman : "Barman",
    Serveur : "Serveur",
    Conseil : "Conseil",
    Secourisme: "Secoursime",
    Menage: "Ménage",
    Autre: "Autre",
} as const

export type Skill = typeof Skill[keyof typeof Skill]
