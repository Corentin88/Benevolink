import { useState } from "react";
import { Skill } from "../../config/Skill";
import { Category } from "../../config/Category";
import { CategorySkills } from "../../config/CategorySkills";

interface SkillBenevole {
  skill : Skill
  category: Category;
  level: number;
}

const ProfileSkills = () => {

  const [isEditing, setIsEditing] = useState(false);
  const [search, setSearch] = useState("");


const [skills, setSkills] = useState<SkillBenevole[]>([
  { skill: Skill.Accueil , category: Category.Service, level: 3 },
  { skill: Skill.Menage, category: Category.Nettoyage, level: 3 },
  ]);

  const deleteSkill = (skill_delete: Skill) => {
    setSkills(skills.filter(skill => skill.skill !== skill_delete));
  };

  const updateLevel = (skill_update: Skill, newLevel: number) => {
    setSkills(skills.map(skill =>
      skill.skill === skill_update ? { ...skill, level: newLevel } : skill
    ));
  };

  // On filtre les compétences pour n'afficher que celles qui correspondent à la recherche et qui ne sont pas déjà ajoutées
  // Object.values(Skill) retourne un tableau de toutes les valeurs de l'objet Skill, sans la clé.
  const suggestions = Object.values(Skill).filter(skill =>
    skill.toLowerCase().startsWith(search.toLowerCase()) &&
    !skills.find(s => s.skill === skill)
  );

  const addSkillFromSearch = (skillAddFromSearch: { skill: Skill; category: Category; level: number }) => {
    setSkills([
      ...skills,
      {
        skill: skillAddFromSearch.skill,
        category: skillAddFromSearch.category,
        level: skillAddFromSearch.level,
      }
    ]);
    setSearch("");
  };

  return (
    <div className="py-16">

      <div className="max-w-7xl mx-auto px-8">

        <div className="flex justify-between items-center mb-10">
          <div className="max-w-7xl mx-auto px-8">

            <h1 className="text-3xl font-bold text-black tracking-tight">
              Gestion des compétences
            </h1>
          </div>
            <button
              className="btn bg-black text-white hover:bg-gray-800 px-8 shadow-md"
              onClick={() => setIsEditing(!isEditing)}
            >
              {isEditing ? "TERMINER" : "GÉRER VOS COMPÉTENCES"}
            </button>
          </div>
        {/* BARRE DE RECHERCHE (MODE EDITION) */}
        {isEditing && (
          <div className="mb-12 relative text-black max-w-xl">

          <input
            type="text"
            placeholder="Rechercher une compétence :"
            className="input input-bordered w-full pr-12 text-lg bg-transparent focus:bg-transparent border border-gray-300"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

            {/* Suggestions dropdown */}
            {search && suggestions.length > 0 && (
              <div className="absolute w-full bg-white shadow-xl rounded-xl mt-2 border z-10">

                {suggestions.map((skill, index) => {

                  //object.entries retourne un tableau de paires [clé, valeur] pour chaque entrée de l'objet.
                  //[_, skills] ignore la clé et ne garde que les compétences du tableau de chaque catégorie.
                  const category = Object.entries(CategorySkills).find(
                    ([_, skills]) => skills.includes(skill)
                    //?.[0] permet de récupérer la première catégorie trouvée, ou undefined si aucune catégorie ne correspond. On cast ensuite en Category pour éviter les erreurs de type.
                  )?.[0] as Category;

                  return (
                    <div
                      key={index}
                      onClick={() => addSkillFromSearch({skill, category, level: 1})}
                      className="px-4 py-3 hover:bg-gray-100 cursor-pointer transition"
                    >
                      <div className="font-medium">{skill}</div>
                      <div className="text-sm text-gray-500">
                        {category}
                      </div>
                    </div>
                  );
                })}

              </div>
            )}
          </div>
        )}

        {/* LISTE DES COMPETENCES */}
        <div className="space-y-8">

          {skills.length === 0 ? (

            <div className="bg-white rounded-2xl shadow-md p-12 text-center border border-gray-100">
              <h3 className="text-xl font-semibold mb-3">
                Aucune compétence renseignée
              </h3>
              <p className="text-gray-500">
                Merci d'en ajouter pour compléter votre profil.
              </p>
            </div>

          ) : (

          skills.map(skill => (
            <div
              key={skill.skill}
              className="bg-white rounded-2xl shadow-md duration-300 p-8 border border-gray-100"
            >
              <div className="flex justify-between items-center">

                <div>
                  <h3 className="text-xl font-semibold text-black">
                    {skill.skill}
                  </h3>
                  <p className="text-sm text-gray-500">
                    {skill.category}
                  </p>
                </div>

                <div className="flex items-center gap-6">

                  {isEditing ? (
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={skill.level}
                      onChange={(e) =>
                        updateLevel(skill.skill, Number(e.target.value))
                      }
                    className="px-6 py-2 bg-gray-100 text-black rounded-xl font-semibold text-lg"
                    />
                  ) : (
                    <div className="px-6 py-2 bg-gray-100 text-black rounded-xl font-semibold text-lg">
                      {skill.level}
                    </div>
                  )}

                  {isEditing && (
                    <button
                      onClick={() => deleteSkill(skill.skill)}
                      className="btn btn-error rounded-xl"
                    >
                      ✕
                    </button>
                  )}

                </div>

              </div>
            </div>
          ))
        )}

        </div>

      </div>
    </div>
  );
};

export default ProfileSkills;
