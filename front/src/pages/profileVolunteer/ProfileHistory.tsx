import { Link } from "react-router";
import type { IEvent } from "../../interfaces/Event";
import EventCard from "../../components/EventCard";
import { useState } from "react";


const Historique = () => {

const Event1: IEvent = {
        id: 1,
        name: "Marathon",
        media_association: [{
            id: 1,
            title: "image",
            url: "https://img.daisyui.com/images/stock/photo-1606107557195-0e29a4b5b4aa.webp",
            organisation_id: 1,
            event_id : 1

        }],
        description: "Une description",
        start: new Date("September 22, 2018 15:00:00"),
        end: new Date("September 22, 2018 16:30:00"),
        address: {
            num:"3",
            street:"Rue du temps",
            city:"Paris",
            postal_code:"75000",
            country:"France"},
        is_publish: true,
        status: "in_progress",
        organization_id: 1,
        organization_name: "CLUB ATHLÉ",
        tasks: [],
        numberOfVolunteer: 50,
        maxVolunteer: 100,
         event_domain: [
            "Sport",
            "Autre"
         ]
    }
    const Event2: IEvent = {
        id: 2,
        name: "Concert",
        media_association: [{
            id: 1,
            title: "image",
            url: "https://img.daisyui.com/images/stock/photo-1606107557195-0e29a4b5b4aa.webp",
            organisation_id: 1
        }],
        description: "Une description",
        start: new Date("September 22, 2018 15:00:00"),
        end: new Date("September 22, 2018 16:30:00"),
        address: {
            num:"3",
            street:"Rue du temps",
            city:"Paris",
            postal_code:"75000",
            country:"France"},
        is_publish: true,
        status: "in_progress",
        organization_id: 1,
        organization_name: "CLUB ATHLÉ",
        tasks: [],
        numberOfVolunteer: 50,
        maxVolunteer: 100,
        event_domain: [
            "Culture"
        ]
    }

    const Event3: IEvent = {
        id: 3,
        name: "Marathon",
        media_association: [{
            id: 1,
            title: "image",
            url: "https://img.daisyui.com/images/stock/photo-1606107557195-0e29a4b5b4aa.webp",
            organisation_id: 1
        }],
        description: "Une description d'un événement fini",
        start: new Date("September 22, 2018 15:00:00"),
        end: new Date("September 22, 2018 16:30:00"),
        address: {
            num:"3",
            street:"Rue du temps",
            city:"Paris",
            postal_code:"75000",
            country:"France"},
        is_publish: true,
        status: "end",
        organization_id: 1,
        organization_name: "CLUB ATHLÉ",
        tasks: [],
        numberOfVolunteer: 100,
        maxVolunteer: 100,
         event_domain: [
            "Sport",
            "Autre"
         ]
    }

      const [filter, setFilter] = useState<"in_progress" | "end">("in_progress");
      const Eventstable: IEvent[] = [Event1, Event2, Event3]

      const filteredEvents = Eventstable.filter(
        event => event.status === filter
      );

  return (

    <div>

      <div className="flex gap-4 py-5 justify-center">
        <button
          onClick={() => setFilter("in_progress")}
          className={`btn ${filter === "in_progress" ? "btn-success text-black" : "btn-neutral"}`}
        >
          Vos événements à venir
        </button>

        <button
          onClick={() => setFilter("end")}
          className={`btn ${filter === "end" ? "btn-success text-black" : "btn-neutral"}`}
        >
          Vos événements effectués
        </button>
      </div>

        {/** LIST OF CARDS */}
        <div className=" flex items-center gap-5 py-10 justify-center flex-wrap m-2.5 ">
          {filteredEvents.map((item) => (
            <Link
              key={item.id}
              //to={`/event/${item.id}`}
              to={`/event/`}
              className="cursor-pointer"
            >
              <EventCard Events={item} />
            </Link>
          ))}
        </div>

      <div className="join flex justify-center gap-3 py-4">

      <input
        className="join-item btn btn-square"
        type="radio"
        name="options"
        aria-label="1"
        />
      <input className="join-item btn btn-square" type="radio" name="options" aria-label="2" />
      <input className="join-item btn btn-square" type="radio" name="options" aria-label="3" />
      <input className="join-item btn btn-square" type="radio" name="options" aria-label="4" />
    </div>

  </div>
  )
};

export default Historique;
