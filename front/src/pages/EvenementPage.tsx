import { CalendarDays, Clock, MapPin } from "lucide-react";
import ProgressBar from "../components/ProgressBar";
import type { Task } from "../interfaces/Task";
import { Link, useNavigate, useParams } from "react-router";
import BackButton from "../components/BackButton";
import ListDomain from "../components/ListDomain";
import InscriptionModal from "../components/InscriptionModal";
import ListCategory from "../components/ListCategory";
import { useAuthStore } from "../store/auth.store";
import { useOneEvent } from "../services/hooks/use-event.service";
import type { IEvent } from "../interfaces/Event";
import { useTaskOneEventVolunteer } from "../services/hooks/use-task.service";
import { useEffect } from "react";
import { useClubByOrganisatorId } from "../services/hooks/use-club.service";

const EvenementPage = () => {
    const user = useAuthStore((state) => state.user);
    const navigate = useNavigate();
    const params = useParams();
    const EventId = params.id ? Number(params.id) : null;
    const { data: event, isLoading, isError } = useOneEvent(EventId ?? 0);
    const { data: userTasks = [] } = useTaskOneEventVolunteer(EventId ?? 0)
    const { data: userClub = [] } = useClubByOrganisatorId(user?.id ?? 0)

    let isAuth: boolean = false;
    let isBene: boolean = false;

    switch (user?.role) {
        case "organisator":
            isAuth = true
            isBene = false
            break;

        case "volunteer":
            isAuth = true
            isBene = true
            break;

        default:
            break;
    }

    useEffect(() => {
        if (EventId === null || Number.isNaN(EventId)) {
            navigate("/404");
        }
    }, [EventId, navigate]);

    useEffect(() => {
        if (!isLoading && event === undefined) return
    }, [event, isLoading])

    if (EventId === null) {
        return null;
    }

    if (isLoading) {
        return <div className="text text-black"> Chargement ... </div>
    }

    if (isError) {
        return <div className="text text-black">Erreur API</div>
    }

    if (!event) {
        return <div className="text text-black">Chargement des données...</div>
    }


    const eventLoad: IEvent = event
    const Start = new Date(eventLoad.start)
    const End = new Date(eventLoad.end)
    const isVolunteerThisEvent: boolean = userTasks?.length > 0;
    const isOrganizatorThisEvent: boolean = userClub.some(club => club.id === eventLoad?.organization_id);

    const openModal = () => {
        const divModal = document.getElementById("inscription_Modal") as HTMLDialogElement | null

        if (divModal !== null) {
            divModal.showModal()
        }
    }

    return (
        <div className="EventPage text-black p-1.5 sm:p-5 md:flex flex-col justify-center items-center">
            <div className=" md:max-w-5xl">
                <div className=" flex">
                    <BackButton />
                </div>
                <div className="carouselImg flex items-center justify-center " >
                    <div className="carousel rounded-box w-4/6">
                        {
                            eventLoad.media_association.map((imgs, index) => {
                                return (
                                    <div className="carousel-item w-full" key={index}>
                                        <img
                                            src={imgs.url}
                                            className="
                                                max-w-full
                                                max-h-72 sm:max-h-96 md:max-h-120 lg:max-h-184
                                                w-auto h-auto
                                                rounded-sm
                                                object-contain"
                                            alt={imgs.title} />
                                    </div>
                                )
                            })
                        }
                    </div>
                </div>

                <div className="flex flex-col">
                    <h1 className="text text-4xl p-5"> {eventLoad.name}</h1>
                    <div className="flex flex-row">
                        <ListDomain domain={eventLoad.event_domain} displayOne={false} />
                    </div>
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4" />
                            <span>Lieux : {eventLoad.address.num + " " + eventLoad.address.street + " " + eventLoad.address.city}</span>
                        </div>

                        <div className="flex items-center gap-2">
                            <CalendarDays className="w-4 h-4" />
                            <span>Date : {Start.getDate().toString() + "/" + (Start.getMonth() + 1) + "/" + Start.getFullYear()}</span>
                        </div>

                        <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4" />
                            <span>Horaire : {Start.getHours().toString() + "h / " + End.getHours().toString() + "h " + End.getMinutes().toString()}</span>
                        </div>
                    </div>

                    <Link
                        to={`/club/${eventLoad.organization_id}`}
                        className="btn btn-neutral self-end mt-4 ">
                        {eventLoad.organization_name}
                    </Link>
                    <div className="divider divider-neutral" />

                    <span className="text mt-4 whitespace-pre-line">
                        {eventLoad.description}
                    </span>
                </div>
                <div className="divider divider-neutral" />
                <h1 className=" text-4xl flex items-center justify-center p-2">Besoin bénévole : </h1>
                <div className="flex items-center justify-center w-div">
                    <div className=" w-100 max-w-275 sm:w-screen ">
                        <ul className="list bg-navbarFond rounded-box shadow-md -mx-1.5">
                            {
                                (eventLoad.task ?? []).map((task: Task, index: number) => {
                                    return (
                                        <li className=" m-2.5 w-div" key={index}>
                                            <ProgressBar isCard={false} TaskName={task.name} numberOfVolunteer={task?._count.task_assign} maxVolunteer={task.number_of_volunteer} />
                                        </li>
                                    )
                                })
                            }
                        </ul>
                    </div>
                </div>

                {
                    isAuth ?
                        isBene ?
                            <div>
                                {
                                    isVolunteerThisEvent ?
                                        <div className=" flex flex-col items-center gap-4">
                                            <div className="divider divider-neutral" />
                                            <div>
                                                <h1 className=" text-4xl flex items-center justify-center p-2">Vos tâches : </h1>
                                            </div>
                                            {
                                                userTasks?.map((task, index) => {
                                                    return (
                                                        <div key={index} className=" rounded-box p-4 border flex flex-col items-center w-fit">
                                                            <h3 className=" text-xl flex items-center justify-center p-2">{task.name}</h3>
                                                            <div className=" flex flex-row">
                                                                <ListCategory category={task.skill_category} displayOne={false} />
                                                            </div>
                                                            <div>
                                                                <p className="text mt-4 whitespace-pre-line">
                                                                    {task.description}
                                                                </p>
                                                            </div>
                                                            <div className="flex flex-col sm:flex-row gap-4 items-center justify-center">
                                                                <button className="btn btn-error w-full sm:w-auto">
                                                                    Se désinscrire
                                                                </button>
                                                                <button className="btn btn-success w-full sm:w-auto">
                                                                    Confirmer tâches éffectuée
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )
                                                })
                                            }
                                        </div>
                                        :
                                        <div className="flex items-center justify-center py-2">
                                            <button className="btn btn-success" onClick={() => openModal()}>Dévenir Bénévole pour cette événement</button>
                                            <InscriptionModal Task={eventLoad.task ?? []} />
                                        </div>
                                }
                            </div>
                            :
                            <div>
                                { /* créer une nouvelle variable ? pour savoir si c'est l'événement de l'organisateur */
                                    isOrganizatorThisEvent ?
                                        <div className="flex items-center justify-center my-4">
                                            {/* à modif quand la page gestion des postulant est faite*/}
                                            <Link to={"/Applly"}
                                                className="btn btn-neutral"
                                            >
                                                List Bénévole inscrit
                                            </Link>
                                        </div>
                                        :
                                        <div className="flex items-center justify-center my-4">
                                            <Link to={"/Choose-signup"}
                                                className="btn btn-neutral"
                                            >
                                                Dévenir bénévole
                                            </Link>
                                        </div>
                                }
                            </div>
                        :
                        <div className="flex items-center justify-center my-4">
                            <Link to={"/Choose-signup"}
                                className="btn btn-neutral"
                            >
                                Dévenir bénévole
                            </Link>
                        </div>
                }
            </div>
        </div>
    )
}

export default EvenementPage;
