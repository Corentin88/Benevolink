import { api } from "../utils/axios-client";

export interface ITaskPreset {
    id: number
    name: string
    status: "in_progress"
    type: "before" | "during" | "after"
    number_of_volunteer: number
    /** Description proposée (6d.4), copiée dans la mission */
    description: string | null
    archived_at: string | null
    version: number
    /** Compétences suggérées : compétences publiées du catalogue */
    skills: string[]
    /** Catégorie de mission suggérée (lot 6b) */
    category: string | null
    categories: string[]
}

export class TaskPreset {
    static async getTaskPreset(): Promise<ITaskPreset[]> {
        const { data } = await api.get("/task-preset/task-preset")
        return data
    }
}
