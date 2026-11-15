import { Category } from "./Category";


export const CATEGORY_STYLES: Record<Category, string> = {
    [Category.Securite]: "bg-blue-500 text-white",
    [Category.Restauration]: "bg-purple-500 text-white",
    [Category.Nettoyage]: "bg-green-500 text-white",
    [Category.Autre]: "bg-gray-500 text-white",
    [Category.Service]: "bg-brown-500 text-white",
}

export const getDomainStyle = (category?: string) =>
    CATEGORY_STYLES[category as Category] ?? "bg-gray-300 text-black"
