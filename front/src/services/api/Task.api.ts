import type { SlotInput, SlotStatus, Task, TaskInput } from "../../interfaces/Task";
import { api } from "../utils/axios-client";

export class TaskApi {
    static async getTaskOneEventVolunteer(eventId: number): Promise<Task[]> {
        const { data } = await api.get(`/Task/Event/${eventId}/user/`)
        return data
    }

    static async createTask(eventId: number, body: TaskInput & { slots: SlotInput[] }): Promise<Task> {
        const { data } = await api.post(`event/${eventId}/tasks`, body)
        return data
    }

    static async updateTask(taskId: number, body: Partial<TaskInput> & { version: number }): Promise<Task> {
        const { data } = await api.patch(`task/${taskId}`, body)
        return data
    }

    static async deleteTask(taskId: number, version: number): Promise<void> {
        await api.delete(`task/${taskId}`, { params: { version } })
    }

    static async addSlot(taskId: number, body: SlotInput & { version: number }): Promise<Task> {
        const { data } = await api.post(`task/${taskId}/slots`, body)
        return data
    }

    static async updateSlot(
        slotId: number,
        body: Partial<SlotInput> & { status?: Exclude<SlotStatus, "cancelled">; version: number },
    ): Promise<Task> {
        const { data } = await api.patch(`task-slot/${slotId}`, body)
        return data
    }

    static async deleteSlot(slotId: number, version: number): Promise<Task> {
        const { data } = await api.delete(`task-slot/${slotId}`, { params: { version } })
        return data
    }

    /** Catégories de compétences proposées (référentiel en base) */
    static async getCategories(): Promise<{ name: string }[]> {
        const { data } = await api.get("skill_category")
        return data
    }
}
