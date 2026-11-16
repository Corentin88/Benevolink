import { useEffect, useState } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import type { Image } from "../interfaces/Image";
import type { Task } from "../interfaces/Task";
import ProgressBar from "../components/ProgressBar";
import CreateTaskModal from "../components/CreateTaskModal";
import AddImageModal from "../components/AddImageModal";
import AddressForm, { Address_Rules } from "../components/AddressForm";
import { CircleCheckBig, TriangleAlert } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import type { Address } from "../interfaces/Address";
import { useAuthStore } from "../store/auth.store";
import {
  useCreateEvent,
  useOneEvent,
  usePatchEvent,
} from "../services/hooks/use-event.service";
import { useTablePreset } from "../services/hooks/use-task_preset.service";
import type { Club } from "../interfaces/Club";
import { useMyClubs } from "../services/hooks/use-club.service";
import PageHeader from "../components/Header";
import { useGetDomain } from "../services/hooks/use-domain.service";

export interface CreateEventData {
  name: string;
  description: string;
  organization: string;
  organization_id: number;
  address: Omit<Address, "id">;
  country: string;
  StartDate: string;
  EndDate: string;
  Domain: string[];
  Images: Image[];
  Tasks: Omit<Task, "_count">[];
  isPublish: boolean;
  status: string;
}

const CreateEvenement = () => {
  const params = useParams();
  const createEvent = useCreateEvent();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  // Seules les associations actives peuvent publier des événements (API : 409 sinon)
  const myClubs = useMyClubs(!!user);
  const Club = {
    ...myClubs,
    data: myClubs.data?.filter((club) => club.status === "active"),
  };
  const { data: TablePreset } = useTablePreset();
  const { data: domainList = [] } = useGetDomain();

  if (!Club) {
    navigate("/club/create");
  }

  const EventId = params.id ? Number(params.id) : null;
  const { data: EventToEdit } = useOneEvent(EventId ?? 0);
  const { mutate: patchEvent, isSuccess: IsSucessPatchEvent } =
    usePatchEvent(EventId ?? 0);

  const OrgaTable: string[] = Club.data?.map((club: Club) => club.name) ?? [];

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);

  const formatForInput = (date: Date | string) => {
    const d = new Date(date);
    return d.toISOString().slice(0, 16);
  };

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    reset,
    trigger,
    formState: { errors },
  } = useForm<CreateEventData>({
    mode: "onSubmit",
    defaultValues: {
      Tasks: [],
      Images: [],
    },
  });

  useEffect(() => {
    if (EventToEdit) {
      reset({
        name: EventToEdit.name,
        description: EventToEdit.description,
        Domain: EventToEdit.event_domain,
        Images: EventToEdit.media_association,
        organization: EventToEdit.organization_name,
        address: EventToEdit.address,
        StartDate: formatForInput(EventToEdit.start),
        EndDate: formatForInput(EventToEdit.end),
        Tasks: EventToEdit.task,
      });
    }
  }, [reset, EventToEdit]);

  const organisationName = watch("organization");

  const onSubmit = (data: CreateEventData) => {
    if (EventId) {
      //update

      patchEvent({
        ...data,
        status: EventToEdit?.status,
        id: EventToEdit?.id,
        address_id: EventToEdit?.address.id,
      });

      setTimeout(() => {
        navigate(`/event/${EventId}`);
      }, 3000);
    } else {
      //add en DB
      createEvent.mutate({ ...data });

      setTimeout(() => {
        navigate("/");
      }, 3000);
    }
  };

  const {
    fields: taskFields,
    append: appendTask,
    remove: removeTask,
  } = useFieldArray({
    control,
    name: "Tasks",
  });

  const {
    fields: imageFields,
    append: appendImage,
    remove: removeImage,
  } = useFieldArray({
    control,
    name: "Images",
  });

  const startValue = watch("StartDate");
  const endValue = watch("EndDate");

  const startDate = startValue ? new Date(startValue) : null;
  const endDate = endValue ? new Date(endValue) : null;

  const getEstimatedDuration = (start: Date, end: Date): string => {
    if (end <= start) return "Durée invalide";

    const diffMs = end.getTime() - start.getTime();

    const totalMinutes = Math.floor(diffMs / 60000);
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    const isSameDay = start.toDateString() === end.toDateString();

    if (isSameDay) {
      return `${hours}h ${minutes}min`;
    }

    return `${days}j ${hours}h ${minutes}min`;
  };

  return (
    <>
      <PageHeader
        title="Créer un événement"
        subtitle="Création d'un nouvel événement"
        backButton={{ fallbackTo: "/", label: "Retour vers l'accueil" }}
        maxWidth="max-w-7xl"
      />
      <div className="flex flex-col items-center justify-start px-4 py-24 md:py-24">
        <h1 className="text-2xl md:text-3xl font-bold text-black mb-24 md:mb-12 text-center">
          Créer un événement
        </h1>
        <form
          className="w-full max-w-xs md:max-w-sm space-y-6"
          onSubmit={handleSubmit(onSubmit)}
        >
          <div>
            <label className="block text-sm font-medium text-black">
              Nom de l'événement :
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
              <input
                id="name"
                type="name"
                className=" block w-full bg-transparent py-2 pr-3 pl-1 text-sm text-black focus:outline-none"
                {...register("name", {
                  validate: (value, formValues) => {
                    if (formValues.isPublish && !value) {
                      return "Nom requis";
                    }
                    return true;
                  },
                })}
              />
            </div>
            {errors.name && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.name.message}
              </span>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-black">
              Association
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5 h-full px-3">
              <select
                className=" select select-bordered bg-white text-black w-full h-12"
                {...register("organization", {
                  // Le serveur exige une association, y compris pour un brouillon
                  validate: (value) => (value ? true : "organization requise"),
                })}
              >
                <option value="">--Veuillez choisir une option--</option>
                {OrgaTable.map((OrgName, index) => (
                  <option value={OrgName} key={index}>
                    {OrgName}
                  </option>
                ))}
              </select>
            </div>
            {errors.organization && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.organization.message}
              </span>
            )}
          </div>

          <div>
            <AddressForm
              register={register}
              errors={errors}
              requireAddress={Address_Rules.clubOrEvent}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-black">
              Date de début de l'événement :
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
              <input
                id="StartDate"
                type="datetime-local"
                className="input block w-full md: bg-white py-2 pr-3 pl-1 text-sm text-black focus:outline-none"
                {...register("StartDate", {
                  validate: (value, formValues) => {
                    if (formValues.isPublish && !value) {
                      return "Date de début requise";
                    }
                    return true;
                  },
                })}
              />
            </div>
            {errors.StartDate && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.StartDate.message}
              </span>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-black">
              Date de Fin de l'événement :
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
              <input
                id="EndDate"
                type="datetime-local"
                className="input block w-full md: bg-white py-2 pr-3 pl-1 text-sm text-black focus:outline-none"
                {...register("EndDate", {
                  validate: (value, formValues) => {
                    if (formValues.isPublish && !value) {
                      return "Date de fin requise";
                    }
                    return true;
                  },
                })}
              />
            </div>
            {errors.EndDate && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.EndDate.message}
              </span>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-black">
              Domain
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5 h-full px-3">
              <select
                multiple
                className="flex items-center select select-bordered bg-white text-black w-full h-full"
                {...register("Domain", {
                  validate: (value, formValues) => {
                    if (formValues.isPublish && !value) {
                      return "Domain requis";
                    }
                    return true;
                  },
                })}
              >
                <option value="">--Veuillez choisir une option--</option>
                {domainList.map((domain) => {
                  return (
                    <option value={domain.name} key={domain.name}>
                      {domain.name}
                    </option>
                  );
                })}
              </select>
            </div>
            {errors.Domain && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.Domain.message}
              </span>
            )}
          </div>

          <div className="text text-black flex flex-col items-center">
            {startDate && endDate && (
              <h1 className="mt-3 text-sm text-gray-700">
                Durée estimée :
                <span className="font-semibold ml-1">
                  {getEstimatedDuration(startDate, endDate)}
                </span>
              </h1>
            )}
          </div>

          <div className="flex flex-col items-center">
            <button
              type="button"
              className="btn"
              onClick={() => setIsImageModalOpen(true)}
            >
              Ajouter une image
            </button>
          </div>

          <div className="flex items-center justify-center w-div">
            <div className=" w-100 max-w-275 sm:w-screen ">
              <ul className="list bg-navbarFond rounded-box shadow-md -mx-1.5">
                {imageFields.length > 0 &&
                  imageFields.map((img: Image, index: number) => {
                    return (
                      <li className=" m-2.5 w-div flex gap-2" key={index}>
                        <div className=" w-full">
                          <p>{img.title}</p>
                        </div>
                        <div className=" flex">
                          <button
                            className=" btn btn-xs btn-error self-center"
                            type="button"
                            onClick={() => removeImage(index)}
                          >
                            Supprimer
                          </button>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-black">
              Description
            </label>
            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
              <textarea
                className="textarea block w-full md: bg-transparent py-2 pr-3 pl-1 text-sm text-black focus:outline-none"
                placeholder="Description de l'événement"
                {...register("description", {
                  validate: (value, formValues) => {
                    if (formValues.isPublish && !value) {
                      return "Description requis";
                    }
                    return true;
                  },
                })}
              />
            </div>
            {errors.description && (
              <span className="text-red-500 text-xs mt-1 block">
                {errors.description.message}
              </span>
            )}
          </div>

          <div>
            <div className="text text-black flex flex-col items-center">
              <h1 className="mt-3 text-sm text-gray-700 self-start">
                {" "}
                Besoins Bénévoles
              </h1>
            </div>
            <div className="text text-black flex flex-col items-center">
              <button
                className="btn btn-neutral"
                type="button"
                onClick={() => setIsTaskModalOpen(true)}
              >
                Ajouter des tâches
              </button>
            </div>
          </div>

          <div className="flex items-center justify-center w-div">
            <div className=" w-100 max-w-275 sm:w-screen ">
              <ul className="list bg-navbarFond rounded-box shadow-md -mx-1.5">
                {taskFields.length > 0 &&
                  taskFields.map(
                    (task: Omit<Task, "_count">, index: number) => {
                      return (
                        <li className=" m-2.5 w-div flex gap-2" key={index}>
                          <div className=" w-full">
                            <ProgressBar
                              isCard={false}
                              TaskName={task.name}
                              numberOfVolunteer={0}
                              maxVolunteer={task.number_of_volunteer}
                            />
                          </div>
                          <div className=" flex">
                            <button
                              className=" btn btn-xs btn-error self-center  "
                              type="button"
                              onClick={() => removeTask(index)}
                            >
                              Supprimer
                            </button>
                          </div>
                        </li>
                      );
                    },
                  )}
              </ul>
            </div>
          </div>
          <div>
            <input type="hidden" {...register("isPublish")} />
            <input type="hidden" {...register("organization_id")} />
          </div>

          <div className="flex flex-col items-center ">
            <button
              type="submit"
              className="rounded-md w-full mt-4 btn btn-success px-4 py-2 text-sm font-semibold text-white hover:bg-green-800 transition"
              onClick={async () => {
                setValue("isPublish", true);
                setValue(
                  "organization_id",
                  Club.data?.find(
                    (club: Club) => club.name === organisationName,
                  )?.id as number,
                );
                const valid = await trigger();

                if (!valid) return;
              }}
            >
              Confirmer la Création et Publier
            </button>

            <button
              className="rounded-md w-fit mt-4 btn btn-warning px-4 py-2 text-sm font-semibold text-white hover:bg-yellow-700 transition self-start"
              type="button"
              onClick={() => {
                setValue("isPublish", false);
                setValue(
                  "organization_id",
                  Club.data?.find(
                    (club: Club) => club.name === organisationName,
                  )?.id as number,
                );
                handleSubmit(onSubmit)();
              }}
            >
              Sauvegarder en brouillon
            </button>
          </div>

          <CreateTaskModal
            isOpen={isTaskModalOpen}
            onClose={() => setIsTaskModalOpen(false)}
            onAddTask={(newTask) => {
              appendTask(newTask);
              setIsTaskModalOpen(false);
            }}
            TablePreset={TablePreset ?? []}
          />

          <AddImageModal
            isOpen={isImageModalOpen}
            onClose={() => setIsImageModalOpen(false)}
            onAddImage={(newImage) => {
              appendImage(newImage);
              setIsImageModalOpen(false);
            }}
          />
        </form>

        <div
          role="alert"
          className={`alert alert-success mt-5 ${createEvent.isSuccess ? "" : "hidden"}`}
        >
          <CircleCheckBig />
          <span>Votre événement a été crée avec succès!</span>
        </div>
        <div
          role="alert"
          className={`alert alert-success mt-5 ${IsSucessPatchEvent ? "" : "hidden"}`}
        >
          <CircleCheckBig />
          <span>Votre événement a été modifié avec succès!</span>
        </div>

        <div role="alert" className="alert alert-warning hidden">
          <TriangleAlert />
          <span>Attention: Evenement crée en brouillon !</span>
        </div>
      </div>
    </>
  );
};

export default CreateEvenement;
