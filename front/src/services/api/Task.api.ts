import type { Task } from "../../interfaces/Task";
import { api } from "../utils/axios-client";
import { Category } from "../../config/Category";

type RawTask = Omit<Task, "skill_category"> & {
    task_skill_category: { skill_CATEGORY_NAME: string }[]
}

function mapCategory(tasks: RawTask[]): Task[] {
    return tasks.map(task => ({
        ...task,
        skill_category: task.task_skill_category
            .map((d) => d.skill_CATEGORY_NAME)
            .filter((name: string): name is Category =>
                Object.values(Category).includes(name as Category)
            )
    }))
}

export class TaskApi {
    static async getTaskOneEventVolunteer(eventId: number):Promise<Task[]> {
        const { data } = await api.get(`/Task/Event/${eventId}/user/`)
        const tasks = mapCategory(data)
        return tasks
    }
}
