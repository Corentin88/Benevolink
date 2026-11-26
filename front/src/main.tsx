import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyA11y, loadA11y } from './utils/a11y-preferences'

// Préférences d'accessibilité appliquées avant le premier rendu (aucun changement visible ensuite)
applyA11y(loadA11y())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
