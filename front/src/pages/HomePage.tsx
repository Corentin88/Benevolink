import EventCard from "../components/EventCard";
import type { IEvent } from "../interfaces/Event";
import Logo from "../assets/22ee7569-5c84-4a6d-b163-e2aaf9d2b417-Photoroom.png";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuthStore } from "../store/auth.store";
import { useHomePage, usePage } from "../services/hooks/use-event.service";

const HomePage = () => {

    const [activeIndex, setActiveIndex] = useState<number>(0)
    const [page, setPage] = useState<number>(1)
    const [textWelcome, setTextWelcome] = useState<string>("Événement à venir")

    const { data: homeData, refetch } = useHomePage()
    const { data: pageData } = usePage(page)

    const user = useAuthStore((state) => state.user);
    // Compte unique : missions du bénévole et, s'il gère des associations, leurs événements
    const isAuth: boolean = !!user;

    const Eventstable: IEvent[] = pageData?.Event ?? [];
    const EventUpcoming: IEvent[] = homeData?.EventUpcoming ?? [];
    const EventNeed: IEvent[] = homeData?.EventNeed ?? [];
    const YourEvent: IEvent[] = homeData?.YourEvent ?? [];
    const YourOrganizedEvent: IEvent[] = homeData?.YourOrganizedEvent ?? [];
    const [CarrouselEventCard, setCarrouselCard] = useState<IEvent[]>([])
    // À chaque nouvelle réponse, le carrousel revient sur les événements à venir
    const [prevHomeData, setPrevHomeData] = useState<typeof homeData>(undefined)
    if (homeData !== prevHomeData) {
        setPrevHomeData(homeData)
        if (homeData) {
            setCarrouselCard(EventUpcoming)
        }
    }

    useEffect(() => {
        window.scrollTo({ top: 0, behavior: "smooth" })
    }, [page])

    useEffect(() => {
        if (user?.role) {
            refetch();
        }
    }, [user?.role, refetch]);

    return (
        <div className="HomePage">
            <div className=" flex items-center justify-center">
                <div className="presentation flex flex-col items-center text-center gap-2">
                    <h1 className="text text-black text-3xl"> Donnez votre temps</h1>
                    <h2 className="text text-green-400 text-3xl"> Changez des vies</h2>
                    <img
                        className="img
                                max-w-full
                                max-h-50 sm:max-h-70 md:max-h-100 lg:max-h-120
                                w-auto h-auto
                                rounded-sm
                                object-contain"
                        src={Logo} />
                    <h3 className="text text-black text-2xl"> L’endroit où l’envie d’aider prend vie, pour faire vivre ensemble chaque événement.</h3>
                </div>
            </div>

            <div className=" flex items-center justify-center p-4 gap-8">
                <div className=" sm:flex-col w-3xl">
                    <h2 className="text text-black"> Rerchercher un événement : </h2>
                    <label className="input bg-gray-100 rounded-4xl w-full">
                        <input type="search" className="text text-gray-500" required placeholder="Ville/Département..." />
                        <Search color="#000000" />
                    </label>
                </div>
                <button className="btn btn-neutral self-end">Rechercher</button>
            </div>

            <div className={`BoutonAcceuil flex flex-wrap items-center justify-center p-4 gap-4 ${isAuth ? "hidden" : ""}`}>
                <button className="btn btn-neutral" onClick={() => { setCarrouselCard(EventUpcoming); setTextWelcome("Événement à venir") }}>Événement à venir</button>
                <button className="btn btn-neutral" onClick={() => { setCarrouselCard(EventNeed); setTextWelcome("Événement dans le besoin") }}>Événement dans le besoin</button>
            </div>

            <div className={`BoutonAcceuil flex flex-wrap items-center justify-center p-4 join ${isAuth ? "" : "hidden"}`}>
                <button className="btn join-item btn-neutral p-6" onClick={() => { setCarrouselCard(YourEvent); setTextWelcome("Vos missions à venir") }}>Vos Événements</button>
                {YourOrganizedEvent.length > 0 && (
                    <button className="btn join-item btn-neutral p-6" onClick={() => { setCarrouselCard(YourOrganizedEvent); setTextWelcome("Événements de vos associations") }}>Événements organisés</button>
                )}
                <button className="btn join-item btn-neutral p-6" onClick={() => { setCarrouselCard(EventUpcoming); setTextWelcome("Événement à venir") }}>Événement à venir</button>
                <button className="btn join-item btn-neutral p-6" onClick={() => { setCarrouselCard(EventNeed); setTextWelcome("Événement dans le besoin") }}>Événement dans le besoin</button>
            </div>

            <div className=" flex flex-col justify-center items-center">
                <label className=" text-black text-4xl mb-4">
                    {textWelcome}
                </label>
                <div className="carouselItem flex flex-col w-11/12 justify-center">
                    <div className="carousel rounded-box w-full gap-10">
                        {
                            CarrouselEventCard.length === 0 ?
                                <div className=" flex flex-col items-center w-full">
                                    <span className="text text-black text-2xl rounded-box border-solid border-2 border-black p-4">
                                        Aucun évenement à venir
                                    </span>
                                </div>
                                :
                                CarrouselEventCard.map((Event, index) => (
                                    <div
                                        key={index}
                                        className={"carousel-item"}>
                                        <EventCard Events={Event} />
                                    </div>
                                ))

                        }
                    </div>

                    {/* à voir pour faire fonctionner les boutons rond */}
                    <div className="flex justify-center gap-3 py-4">
                        {
                            CarrouselEventCard.map((_, index) => (
                                <button
                                    key={index}
                                    onClick={() => setActiveIndex(index)}
                                    className={`h-3 w-3 rounded-full transition
                                    ${activeIndex === index
                                            ? "bg-green-600 scale-110"
                                            : "bg-gray-300 hover:bg-green-400"
                                        }`}
                                />
                            ))
                        }
                    </div>
                </div>

            </div>

            <div className="flex flex-wrap justify-center items-center gap-30 m-2.5">
                {
                    Eventstable.length > 0 && Eventstable.map((item, index) => {
                        return <EventCard key={index} Events={item} />
                    })
                }
            </div>

            <div className="join flex items-center justify-center py-4">
                {Array.from({ length: pageData?.totalPages ?? 1 }, (_, i) => i + 1).map(p => (
                    <button
                        key={p}
                        onClick={() => setPage(p)}
                        className={`join-item btn ${page === p ? "btn-active" : ""}`}
                    >
                        {p}
                    </button>
                ))}
            </div>

        </div>

    )
}

export default HomePage;
