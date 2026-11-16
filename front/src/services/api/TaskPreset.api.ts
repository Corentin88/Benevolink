import { api } from "../utils/axios-client";

export interface ITaskPreset {
    id: number
    name: string
    status: "in_progress"
    type: "before" | "during" | "after"
    number_of_volunteer: number
    /** Compétences suggérées : compétences publiées du catalogue */
    skills: string[]
    /** Anciennes catégories (archive, non reprises) */
    legacy_skill_categories: string[]
}

export class TaskPreset {
    static async getTaskPreset(): Promise<ITaskPreset[]> {
        const { data } = await api.get("/task-preset/task-preset")
        return data
    }
}
