import type { Task } from "../interfaces/Task";

interface inscriptionModalProps {
    Task : Task[]
}


const InscriptionModal = ({Task}:inscriptionModalProps) => {
    return (

        <dialog id="inscription_Modal" className="modal">
            <div className="modal-box w-11/12 max-w-5xl bg-white">
                <h3 className="font-bold text-lg">Confirmer l'inscription pour l'événement</h3>
                <p className="py-4">Choisisez vos tâches </p>
                <div className="modal-action flex flex-col items-center">
                    <form method="dialog" className=" flex flex-col w-3/4 items-center">
                        <ul className=" flex flex-col gap-2.5 w-3/4">
                            {
                                Task.map((task: Task, index: number) => {
                                    return (
                                        <li key={index} className="flex flex-col items-center gap-2 p-0.5 py-1.5 rounded-box border border-solid">
                                            <div className="flex w-full items-center gap-2 bg-white">
                                                <input type="checkbox" className="checkbox checkbox-success" />
                                                <span>{task.name}</span>
                                            </div>
                                            <h5> Diponibilité</h5>
                                            <select className="flex items-center w-3/4 select select-bordered text-black bg-white" multiple>
                                                <option value="">--Veuillez selectionner un créneau--</option>
                                                {task.slot_task.map((slot, index) => {

                                                    const options = []

                                                    // Toute la journée si tout est true
                                                    if (slot.slots.morning && slot.slots.afternoon && slot.slots.evening) {
                                                        options.push(
                                                            <option key={`${index}-all`} value={`${slot.date}-all`}>
                                                            {slot.date} - Toute la journée
                                                            </option>
                                                        )
                                                    }

                                                    if (slot.slots.morning) {
                                                        options.push(
                                                            <option key={`${index}-morning`} value={`${slot.date}-morning`}>
                                                            {slot.date} - Matin
                                                            </option>
                                                        )
                                                    }

                                                    if (slot.slots.afternoon) {
                                                        options.push(
                                                            <option key={`${index}-afternoon`} value={`${slot.date}-afternoon`}>
                                                            {slot.date} - Après-midi
                                                            </option>
                                                        )
                                                    }

                                                    if (slot.slots.evening) {
                                                        options.push(
                                                            <option key={`${index}-evening`} value={`${slot.date}-evening`}>
                                                            {slot.date} - Soir
                                                            </option>
                                                        )
                                                    }

                                                    return options
                                                })}
                                            </select>
                                        </li>
                                    )
                                })}
                        </ul>
                        <div className=" flex gap-2 mt-2">
                            <button className="btn btn-outline">Annuler</button>
                            <button className="btn">Confirmation</button>
                        </div>
                    </form>
                </div>
            </div>
        </dialog>
    )
}

export default InscriptionModal;
