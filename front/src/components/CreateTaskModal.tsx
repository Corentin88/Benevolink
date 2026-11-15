import { useState } from "react";
import { Category } from "../config/Category";
import type { Task } from "../interfaces/Task";
import SlotTaskModal from "./SlotTaskModal";
import type { SlotTask } from "../interfaces/SlotTask";
import { CategorySkills } from "../config/CategorySkills";
import type { ITaskPreset } from "../services/api/TaskPreset.api";

interface CreationTaskProps {
    isOpen: boolean
    onClose: () => void
    onAddTask: (task: Omit<Task, '_count'>) => void
    TablePreset: ITaskPreset[]
}

const CreateTaskModal = ({ isOpen, onClose, onAddTask, TablePreset }: CreationTaskProps) => {

    const [isSlotOpen, setIsSlotOpen] = useState<boolean>(false)

    const [name, setName] = useState<string>("")
    const [description, setDescription] = useState<string>("")
    const [number_of_volunteer, setNumberOfVolunteer] = useState<number>(0)
    const [start, setStart] = useState<Date>(new Date())
    const [end, setEnd] = useState<Date>(new Date())
    const [type, setType] = useState<string>("")
    const [skill_category, setCategory] = useState<Category[]>([])
    const [slot_task, setSlotTask] = useState<SlotTask[]>([])

    const [search, setSearch] = useState("")
    const filteredCategories = Object.values(Category).filter((cat) => {
        const searchLower = search.toLowerCase()

        const matchCategory = cat.toLowerCase().includes(searchLower)

        const matchSkill = CategorySkills[cat].some(skill =>
            skill.toLowerCase().includes(searchLower)
        )

        return matchCategory || matchSkill
    })

    const toLocalDateTimeString = (date:Date) => {
        const pad = (n: number) => n.toString().padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };

    if (!isOpen) return null

    const isFormValid = () => {
        return (
            name.trim() &&
            description.trim() &&
            type.trim() &&
            start &&
            end &&
            number_of_volunteer > 0 &&
            slot_task.length > 0
        )
    }

    const handleCreate = () => {
        if (!isFormValid()) {
            alert("Formulaire incomplet.")
            return
        }

        const newTask: Omit<Task, '_count'> = {
            name,
            description,
            status: "in_progress",
            type,
            number_of_volunteer,
            start,
            end,
            skill_category,
            slot_task: slot_task
        }

        onAddTask(newTask)
        setName("")
        setDescription("")
        setCategory([])
        setSearch("")
        setNumberOfVolunteer(0)
        setType("")
        onClose()
    }

    return (
        <div className="modal modal-open z-40">
            <div className="modal-box w-11/12 max-w-5xl bg-white">
                <div className=" flex flex-col items-center">
                    <h3 className="font-bold text-lg text-black flex self-center">Nouvelle Tache</h3>
                </div>

                <div className="modal-action flex flex-col">

                    <div className=" w-3/4 self-center md:w-1/2">
                        <label className="block text-sm font-medium text-black">
                            Select Preset
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <select
                                className="flex items-center select select-bordered bg-white text-black w-full h-12"
                                onChange={(e) => {
                                    const index = e.target.value

                                    if (!index) {
                                        setName("")
                                        setDescription("")
                                        setNumberOfVolunteer(1)
                                        setStart(new Date())
                                        setEnd(new Date())
                                        setType("")
                                        setCategory([])
                                        setSlotTask([])
                                        return
                                    }

                                    const preset = TablePreset[Number(index)]

                                    setName(preset.name)
                                    setNumberOfVolunteer(preset.number_of_volunteer)
                                    setType(preset.type)
                                    setCategory(preset.taskpreset_skill_category.map(s => s.skill_CATEGORY))
                                }}>
                                <option value="" >--Veuillez choisir une option--</option>
                                {
                                    TablePreset.length > 0 && TablePreset.map((task, index) => {
                                        return (
                                            <option className=" m-2.5 w-div" key={index} value={index}> {/* <option key={task.id} value={task.id}> */}
                                                {task.name}
                                            </option>
                                        )
                                    })
                                }
                            </select>
                        </div>
                    </div>

                    <div className="w-4/5 self-center md:w-1/2">
                        <label className="block text-sm font-medium text-black">
                            Compétence :
                        </label>

                        <div className="mt-2 border text-black border-gray-700 rounded-md bg-white/5 p-3">

                            <input
                                type="text"
                                placeholder="Rechercher une catégorie..."
                                className="input input-bordered w-full mb-3 bg-white text-black  border border-gray-700 rounded-box"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)} />

                            <div className="max-h-60 overflow-y-auto pr-2">
                                {filteredCategories.length > 0 ? (
                                    filteredCategories.map((cat) => (
                                        <div key={cat} className="mb-3">
                                            <label className="flex items-center gap-2 font-semibold">
                                                <input
                                                    type="checkbox"
                                                    className="checkbox checkbox-success"
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setCategory(prev => [...prev, cat])
                                                        } else {
                                                            setCategory(prev => prev.filter(c => c !== cat))
                                                        }
                                                    }}
                                                    checked={skill_category.includes(cat)} />
                                                {cat}
                                            </label>

                                            <div className="ml-6 text-sm text-gray-600">
                                                {CategorySkills[cat].join(", ")}
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-sm text-gray-500">Aucun résultat</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div>
                        <label
                            className="block text-sm font-medium text-black">
                            Nom de la tâche :
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <input
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                type="name"
                                className=" block w-full md: bg-transparent py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-black">
                            Description
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <textarea
                                onChange={(e) => setDescription(e.target.value)}
                                className="textarea block w-full md: bg-transparent py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                placeholder="Description de l'événement"
                            />
                        </div>
                    </div>

                    <div>
                        <label
                            className="block text-sm font-medium text-black">
                            Date de début de la tâche :
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <input
                                id="StartDate"
                                type="datetime-local"
                                className="input block w-full md: bg-white py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                value={toLocalDateTimeString(start)}
                                onChange={(e) => setStart(new Date(e.target.value))}
                            />
                        </div>
                    </div>

                    <div>
                        <label
                            className="block text-sm font-medium text-black">
                            Date de Fin de la tâche :
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <input
                                id="EndDate"
                                type="datetime-local"
                                className="input block w-full md: bg-white py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                value={toLocalDateTimeString(end)}
                                onChange={(e) => setEnd(new Date(e.target.value))}
                            />
                        </div>
                    </div>

                    <div className=" w-3/4 self-center md:w-1/2">
                        <label className="block text-sm font-medium text-black">
                            Type de tâche
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                            <select
                                className="flex items-center select select-bordered bg-white text-black w-full  h-12"
                                value={type}
                                onChange={(e) => setType(e.target.value)}>
                                <option value="" >--Veuillez choisir une option--</option>
                                <option value="before">avant</ option>
                                <option value="during">pendant</ option>
                                <option value="after">après</ option>
                            </select>
                        </div>
                    </div>

                    <div className=" w-full">
                        <label
                            className="block text-sm font-medium text-black">
                            Nombre de volontaire :
                        </label>
                        <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5 pl-3 w-full">
                            <input
                                value={number_of_volunteer}
                                id="number_of_volunteer"
                                type="number"
                                className=" block w-full md: bg-transparent py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                onChange={(e) => {
                                    const val = Number(e.target.value)
                                    setNumberOfVolunteer(isNaN(val) ? 0 : val)
                                }} />
                        </div>
                    </div>

                    <div className=" w-3/4 self-center md:w-1/2">
                        <button className="btn btn-outline text-black w-full hover:text-white" type="button" onClick={() => setIsSlotOpen(true)}>Crénaux</button>
                    </div>

                    <div className=" flex gap-2 self-end">
                        <button type="button" className="btn" onClick={onClose}>Annuler</button>
                        <button type="button" className="btn btn-success disabled:opacity" onClick={handleCreate} disabled={!isFormValid()}>Valider la tâche</button>
                    </div>
                </div>
            </div>
            <SlotTaskModal isOpen={isSlotOpen} onClose={() => setIsSlotOpen(false)} start={start} end={end} onConfirm={setSlotTask} />
        </div>
    )
}

export default CreateTaskModal;
