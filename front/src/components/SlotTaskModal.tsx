import { useState } from "react"
import type { SlotPeriod, SlotTask } from "../interfaces/SlotTask"

interface SlotTaskModalProps {
    isOpen: boolean
    onClose: () => void
    start :  Date
    end : Date
    onConfirm: (slots: SlotTask[]) => void
    initialSlots?: SlotTask[]
}
type SlotState = Record<
  string,
  Record<SlotPeriod, boolean>
>

const SlotTaskModal = ({ isOpen, onClose, start, end, onConfirm, initialSlots }: SlotTaskModalProps) =>{

    const [slots, setSlots] = useState<SlotState>({})

    // Réinitialise les créneaux à l'ouverture ou quand les créneaux initiaux changent
    // (ajustement pendant le rendu ; `null` force le calcul au premier rendu)
    const [prevInitialSlots, setPrevInitialSlots] = useState<SlotTask[] | undefined | null>(null)
    const [prevIsOpen, setPrevIsOpen] = useState<boolean | null>(null)
    if (initialSlots !== prevInitialSlots || isOpen !== prevIsOpen) {
        setPrevInitialSlots(initialSlots)
        setPrevIsOpen(isOpen)
        if (initialSlots) {
            const formatted: SlotState = {}
            initialSlots.forEach(slot => {
                formatted[slot.date] = { ...slot.slots }
            })
            setSlots(formatted)
        }
    }

    const normalizeDate = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate())

    const getDaysBetween = (start: Date, end: Date) => {
    const days: Date[] = []

    const current = normalizeDate(start)
    const last = normalizeDate(end)

    while (current <= last) {
        days.push(new Date(current))
        current.setDate(current.getDate() + 1)
    }

    return days
    }

    const toggleSlot = (date: string, period: SlotPeriod) => {
        setSlots(prev => ({
            ...prev,
            [date]: {
            ...prev[date],
            [period]: !prev[date]?.[period]
            }
        }))
    }

    const hasAtLeastOneChecked = Object.values(slots).some(periods =>
        Object.values(periods).some(Boolean)
    )

    const handleConfirm = () => {
        const formattedSlots: SlotTask[] = Object.entries(slots)
            .map(([date, periods]) => ({
            date,
            slots: periods
            }))
            .filter(slot =>
            Object.values(slot.slots).some(value => value === true)
            )

        onConfirm(formattedSlots)
        onClose()
    }

    const days = getDaysBetween(start, end)

    return (
        <div className={`modal z-50 ${isOpen ? "modal-open" : ""}`}>
            <div className="modal-box relative max-w-6xl bg-white text-black">
                <h1 className="text-lg font-bold mb-4">
                Créneaux de la tâche
                </h1>

                {/* TABLEAU */}
                <div className="overflow-x-auto">
                <table className="table table-bordered w-full text-center">

                    <thead>
                    <tr>
                        <th>Jour</th>
                        {days.map((day, index) => (
                        <th key={index} className=" text-black">
                            {day.toLocaleDateString()}
                        </th>
                        ))}
                    </tr>
                    </thead>

                    <tbody>
                    <tr>
                        <td className="font-semibold">Matin</td>
                        {days.map((day, index) => {
                            const dateString = day.toISOString().split("T")[0]

                            return (
                            <td key={index}>
                                <input
                                type="checkbox"
                                className="checkbox checkbox-success"
                                checked={slots[dateString]?.morning ?? false}
                                onChange={() => toggleSlot(dateString, "morning")}
                                />
                            </td>
                            )
                        })}
                    </tr>

                    <tr>
                        <td className="font-semibold">Après-midi</td>
                        {days.map((day, index) => {
                            const dateString = day.toISOString().split("T")[0]

                            return (
                            <td key={index}>
                                <input
                                type="checkbox"
                                className="checkbox checkbox-success"
                                checked={slots[dateString]?.afternoon ?? false}
                                onChange={() => toggleSlot(dateString, "afternoon")}
                                />
                            </td>
                            )
                        })}
                    </tr>

                    <tr>
                        <td className="font-semibold">Soir</td>
                        {days.map((day, index) => {
                            const dateString = day.toISOString().split("T")[0]

                            return (
                            <td key={index}>
                                <input
                                type="checkbox"
                                className="checkbox checkbox-success"
                                checked={slots[dateString]?.evening ?? false}
                                onChange={() => toggleSlot(dateString, "evening")}
                                />
                            </td>
                            )
                        })}
                    </tr>
                    </tbody>

                </table>
                </div>

                <div className="flex gap-2 justify-end mt-6">
                <button
                    className="btn btn-outline"
                    onClick={onClose}
                    type="button"
                >
                    Annuler
                </button>

                <button
                    className="btn"
                    type="button"
                    disabled={!hasAtLeastOneChecked}
                    onClick={handleConfirm}
                >
                    Confirmer
                </button>
                </div>

            </div>
        </div>
    )
}

export default SlotTaskModal;
