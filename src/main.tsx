import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App.tsx'

// Browsers fetch each part of a font once its letters turn up, which would tell the server about a log.
for (const part of document.fonts) void part.load()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
