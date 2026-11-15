import { useState } from "react"
import type { Image } from "../interfaces/Image"

interface CreationTaskProps {
    isOpen: boolean
    onClose: () => void
    onAddImage: (images: Image) => void
    showTitle?: boolean
}

// Le contenu n'est monté qu'à l'ouverture : les hooks ne sont jamais appelés conditionnellement
// et le formulaire repart vide à chaque ouverture.
const AddImageModal = (props: CreationTaskProps) => {
    if (!props.isOpen) return null
    return <AddImageModalContent {...props} />
}

const AddImageModalContent = ({ onClose, onAddImage, showTitle = true }: CreationTaskProps) => {
    const [title, setTitle] = useState<string>("")
    const [url, setUrl] = useState<string>("")

    const isFormValid = () => {

        if (showTitle === false) {
            return url.trim()
        }
        else {
            return title.trim() && url.trim()
        }
    }

    const handleCreate = () => {
        if (!isFormValid()) {
            alert("Formulaire incomplet.")
            return
        }
        const newImage: Image = {
            title,
            url,
        }

        onClose()
        onAddImage(newImage)
    }

    return (
        <div className="modal modal-open z-40">
            <div className="modal-box w-13/20 max-w-2xl bg-white">
                <div className=" flex flex-col items-center">
                    <h3 className="font-bold text-lg text-black flex self-center">Ajouter une image</h3>
                </div>

                <div className="modal-action flex flex-col">

                    {showTitle &&
                        <div>
                            <label
                                className="block text-sm font-medium text-black">
                                titre de l'image :
                            </label>
                            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                                <input
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    type="name"
                                    className=" block w-full md: bg-transparent py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                />
                            </div>
                        </div>
                    }

                    <div className="flex w-full mt-2">
                        <div className="card bg-white/70 rounded-box grid h-20 grow place-items-center w-1/2">
                            <label
                                className="block text-sm font-medium text-black">
                                url de l'image :
                            </label>
                            <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5">
                                <input
                                    value={url}
                                    onChange={(e) => setUrl(e.target.value)}
                                    type="name"
                                    className=" block w-full md: bg-transparent py-2 pr-2 pl-1 text-sm text-black focus:outline-none"
                                />
                            </div>
                        </div>
                        <div className="divider divider-horizontal divider-neutral text-black">OR</div>
                        <div className="card bg-white/70 rounded-box grid h-20 grow place-items-center w-1/2">
                            <input
                                className="file-input text-black bg-white"
                                type="file" />
                        </div>
                    </div>


                    <div className=" flex gap-2 self-end">
                        <button type="button" className="btn" onClick={onClose}>Annuler</button>
                        <button type="button" className="btn btn-success disabled:opacity" onClick={handleCreate} disabled={!isFormValid()}>Valider l'image</button>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default AddImageModal
