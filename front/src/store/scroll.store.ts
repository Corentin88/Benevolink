import { create } from "zustand";
import type { RefObject } from "react";

interface ScrollState {
  mainRef: RefObject<HTMLElement | null> | null; // Référence vers l'élément <main> qui scroll
  setMainRef: (ref: RefObject<HTMLElement | null>) => void; // Fonction pour enregistrer la ref
}

export const useScrollStore = create<ScrollState>((set) => ({
  mainRef: null, // Initialisation de la ref
  setMainRef: (ref) => set({ mainRef: ref }), // Fonction pour mettre à jour la ref
}));
