import type { IEvent } from "../interfaces/Event";
import { CalendarDays, Clock, MapPin } from 'lucide-react';
import ProgressBar from "./ProgressBar";
import ListDomain from "./ListDomain";
import { useNavigate } from "react-router";

interface IEventCard {
    Events: IEvent
}

const EventCard = ({ Events }: IEventCard) => {
    const navigate = useNavigate();
    if (!Events) return null
    return (
        <div className="card bg-black/80 text-white w-96 shadow-sm" onClick={() => navigate(`/event/${Events.id}`)}>
            <figure>
                {Events.media_association[0] ? (
                    <img className=" max-h-57"
                        src={Events.media_association[0].url}
                        alt={Events.media_association[0].title}
                    />
                ) : (
                    // Événement sans image : visuel neutre (plus d'image par défaut externe)
                    <div className="h-40 w-full bg-brand-50 flex items-center justify-center text-brand-600">
                        <CalendarDays className="w-10 h-10" aria-hidden="true" />
                    </div>
                )}
                <div className="absolute top-2 left-2"><ListDomain domain={Events.event_domain} displayOne={true} /></div>
            </figure>
            <div className="card-body">
                <div className="cardTitle">
                    <h2 className="card-title justify-center">
                        {Events.name}
                    </h2>
                </div>
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        <span>Lieux : {"" + Events.address.num + " " + Events.address.street + " " + Events.address.city}</span>
                    </div>

                    <div className="flex items-center gap-2">
                        <CalendarDays className="w-4 h-4" />
                        <span>Date : {new Date(Events.start).getDate() + "/" + (new Date(Events.start).getMonth() + 1) + "/" + new Date(Events.start).getFullYear()}</span>
                    </div>

                    <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        <span>Horaire : {new Date(Events.start).getHours().toString() + "h / " + new Date(Events.start).getHours().toString() + "h " + new Date(Events.start).getMinutes().toString()}</span>
                    </div>
                </div>
                <div className="card-actions justify-start flex-col">
                    <div>
                        Complétion de l'objectif :
                    </div>
                    <div className="progressBar w-full">
                        <ProgressBar isCard={true} numberOfVolunteer={Events.numberOfVolunteer} maxVolunteer={Events.maxVolunteer} />
                    </div>
                </div>
            </div>
        </div>
    )
}

export default EventCard;
