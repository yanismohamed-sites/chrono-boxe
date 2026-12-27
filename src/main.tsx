import { createRoot } from "react-dom/client"

import { App } from "./app.tsx"
import { deviceStorage, restore } from "./persist.ts"

void restore(deviceStorage()).finally(() => createRoot(document.getElementById("app")!).render(<App />))

// Utilisation hors ligne dans la salle.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {})
  })
}
