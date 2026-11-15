const FALLBACK_COLORS = [
  "bg-orange-500 text-white",
  "bg-teal-500 text-white",
  "bg-pink-500 text-white",
  "bg-indigo-500 text-white",
  "bg-yellow-500 text-black",
  "bg-cyan-500 text-white",
  "bg-blue-500 text-white",
  "bg-purple-500 text-white",
  "bg-green-500 text-white",
  "bg-red-500 text-white",
];

function getColorFromName(name: string): string {
  if (!name || typeof name !== "string") return "bg-gray-300 text-black";
  const sum = name.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return FALLBACK_COLORS[sum % FALLBACK_COLORS.length];
}

export const getDomainStyle = (domain?: string | { name: string }): string => {
  if (!domain) return "bg-gray-300 text-black";
  // Si on reçoit un objet { name: "Sport" } par erreur, on extrait le nom
  const name = typeof domain === "string" ? domain : domain.name;
  return getColorFromName(name);
};
