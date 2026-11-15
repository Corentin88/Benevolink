import { Category } from "./Category"
import { Skill } from "./Skill"

export const CategorySkills: Record<Category, Skill[]> = {
  [Category.Securite]: [
    Skill.Secourisme,
  ],
  [Category.Restauration]: [
    Skill.Plonge,
    Skill.Barman,
    Skill.Serveur,
  ],
  [Category.Nettoyage]: [
    Skill.Menage,
  ],
  [Category.Service]: [
    Skill.Accueil,
    Skill.Conseil,
  ],
  [Category.Autre]: [
    Skill.Autre,
  ],
}
