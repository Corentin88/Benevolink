export const Category = {
    Securite: "Securité",
    Restauration: "Restauration",
    Nettoyage: "Nettoyage",
    Service : "Service",
    Autre: "Autre",
} as const

export type Category = typeof Category[keyof typeof Category]
