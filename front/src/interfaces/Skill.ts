import type { Category } from "../config/Category";

export interface Skill {
    id : number;
    name : string;
   // description : string;
    category : Category[];
    //slot_task : string[];
}
