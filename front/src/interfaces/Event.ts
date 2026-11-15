import type { Address } from "./Address";
import type { Image } from "./Image";
import type { Task } from "./Task";

export interface IEvent{
    id : number;
    media_association: Image[];
    name : string;
    description : string;
    start : Date;
    end : Date;
    address : Address;
    is_publish : boolean;
    status : string;
    organization_id : number;
    organization_name : string;
    tasks : Task[];
    numberOfVolunteer : number;
    maxVolunteer : number;
    event_domain : string[];
    task ?: Task[]
}
