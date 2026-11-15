import type { Category } from "../config/Category";
import type { SlotTask } from "./SlotTask";

export interface Task {
    id?: number;
    name: string;
    description: string;
    status: string;
    type: string;
    number_of_volunteer: number;
    start: Date;
    end: Date;
    _count: { "task_assign": number };
    skill_category: Category[];
    slot_task: SlotTask[];
}
