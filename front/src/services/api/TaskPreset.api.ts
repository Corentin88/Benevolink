import type { Category } from "../../config/Category";
import { api } from "../utils/axios-client";

export interface ITaskPresetSkillCategory {
    skill_CATEGORY: Category
}

export interface ITaskPreset {
    id: number
    name: string
    status: "in_progress"
    type: "before" | "during" | "after"
    number_of_volunteer: number
    taskpreset_skill_category: ITaskPresetSkillCategory[]
}

export class TaskPreset {
    static async getTaskPreset(): Promise<ITaskPreset[]> {
        const { data } = await api.get("/task-preset/task-preset")
        return data
    }
}
