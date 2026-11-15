// Teintes pastel + texte foncé (DA : badges colorés mais peu saturés, contraste AA).
// Classes écrites en entier pour que Tailwind les détecte.
const FALLBACK_COLORS = [
  "bg-orange-50 text-orange-800 ring-orange-200",
  "bg-teal-50 text-teal-800 ring-teal-200",
  "bg-pink-50 text-pink-800 ring-pink-200",
  "bg-indigo-50 text-indigo-800 ring-indigo-200",
  "bg-yellow-50 text-yellow-800 ring-yellow-200",
  "bg-cyan-50 text-cyan-800 ring-cyan-200",
  "bg-sky-50 text-sky-800 ring-sky-200",
  "bg-violet-50 text-violet-800 ring-violet-200",
  "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "bg-rose-50 text-rose-800 ring-rose-200",
];

const NEUTRAL = "bg-gray-100 text-gray-700 ring-gray-200";

function getColorFromName(name: string): string {
  if (!name || typeof name !== "string") return NEUTRAL;
  const sum = name.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return FALLBACK_COLORS[sum % FALLBACK_COLORS.length];
}

export const getDomainStyle = (domain?: string | { name: string }): string => {
  if (!domain) return NEUTRAL;
  // Si on reçoit un objet { name: "Sport" } par erreur, on extrait le nom
  const name = typeof domain === "string" ? domain : domain.name;
  return getColorFromName(name);
};
