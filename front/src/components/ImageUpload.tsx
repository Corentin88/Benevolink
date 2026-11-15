import { useState } from "react";
import type { UseFormSetValue } from "react-hook-form";
import type { CreateClubForm } from "../interfaces/CreateClubForm";
import AddImageModal from "./AddImageModal";

interface ImageUploadProps {
  setValue: UseFormSetValue<CreateClubForm>;
  initialPreview?: string;
}

const ImageUpload = ({ setValue, initialPreview }: ImageUploadProps) => {
  const [preview, setPreview] = useState<string | null>(initialPreview || null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  return (
    <div className="lg:w-96 flex flex-col gap-4 bg-white p-6 rounded-lg shadow">
      <h2 className="text-xl font-semibold text-black border-b pb-2">
        Image de l'association
      </h2>

      <div className="flex flex-col items-center gap-4">
        {preview ? (
          <img
            src={preview}
            className="max-w-full max-h-64 w-auto h-auto rounded-lg object-contain shadow-md"
            alt="Aperçu"
            onError={() => setPreview(null)}
          />
        ) : (
          <div className="w-full h-64 bg-gray-100 rounded-lg flex flex-col items-center justify-center text-gray-400 border-2 border-dashed border-gray-300">
            <svg className="w-16 h-16 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-sm">Aucune image sélectionnée</p>
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="w-full border border-gray-300 px-4 py-2 rounded-md text-sm text-center bg-white text-black hover:bg-black hover:text-white cursor-pointer transition"
        >
          {preview ? "Changer l'image" : "Ajouter une image"}
        </button>

        {preview && (
          <button
            type="button"
            onClick={() => {
              setPreview("mediaUrl");
              setValue("mediaUrl", undefined);
            }}
            className="text-sm text-red-500 hover:underline"
          >
            Supprimer l'image
          </button>
        )}
      </div>

      <AddImageModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onAddImage={(image) => {
          setPreview(image.url);
          setValue("mediaUrl", image.url);
          setIsModalOpen(false);
        }}
      />
    </div>
  );
};

export default ImageUpload;
