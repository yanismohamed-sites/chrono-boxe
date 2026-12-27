import * as React from "react"

import { unlock } from "./audio.ts"
import type { Config } from "./engine.ts"
import { Favorites } from "./favorites.tsx"
import { History } from "./history.tsx"
import { Home } from "./home.tsx"
import { Session } from "./session.tsx"
import { askToKeep, deviceStorage, storageBlocked, writeBackup } from "./persist.ts"
import { addSession, builtins, isSaved, KEY, load, parseData, save, serialize, type Data, type Session as Saved } from "./store.ts"

const FAILED = "Enregistrement impossible sur cet appareil."

type View = { name: "home" } | { name: "history" } | { name: "favorites" } | { name: "session"; title: string; config: Config }

export function App() {
  const [data, setData] = React.useState<Data>(() => load(deviceStorage()))
  const [view, setView] = React.useState<View>({ name: "home" })
  const [notice, setNotice] = React.useState(() => (storageBlocked() ? "Stockage bloqué : rien ne sera gardé." : ""))
  const preset = data.presets.find((p) => p.id === data.lastId) ?? data.presets[0]!

  // Chaque changement est écrit tout de suite, sans attendre la fermeture.
  const update = React.useCallback((next: Data) => {
    setData(next)
    const written = save(deviceStorage(), next)
    writeBackup(serialize(next))
    if (next.presets.length > builtins().length) askToKeep()
    setNotice(written ? "" : FAILED)
    return written
  }, [])

  // Un autre onglet, ou un retour sur la page, ne doit pas réécrire d'anciennes données par-dessus les favoris.
  React.useEffect(() => {
    const reread = () => {
      let text: string | null = null
      try {
        text = deviceStorage()?.getItem(KEY) ?? null
      } catch {
        return
      }
      if (!isSaved(text)) return
      setData((current) => {
        const fresh = parseData(text)
        return fresh.presets.some((p) => p.id === current.lastId) ? { ...fresh, lastId: current.lastId } : fresh
      })
    }
    const onStorage = (event: StorageEvent) => event.key === KEY && reread()
    const onShow = (event: PageTransitionEvent) => event.persisted && reread()
    window.addEventListener("storage", onStorage)
    window.addEventListener("pageshow", onShow)
    return () => {
      window.removeEventListener("storage", onStorage)
      window.removeEventListener("pageshow", onShow)
    }
  }, [])

  const keep = (session: Saved) => update(addSession(data, session))

  if (view.name === "session")
    return (
      <Session
        name={view.title}
        config={view.config}
        onFinish={keep}
        onExit={(session) => {
          if (session) setNotice(keep(session) ? "Séance enregistrée dans l’historique." : FAILED)
          setView({ name: "home" })
        }}
      />
    )

  if (view.name === "history") return <History data={data} update={update} onBack={() => setView({ name: "home" })} />

  if (view.name === "favorites")
    return (
      <Favorites
        data={data}
        update={update}
        selected={preset.id}
        notice={notice}
        onChoose={(id) => {
          update({ ...data, lastId: id })
          setView({ name: "home" })
        }}
        onBack={() => setView({ name: "home" })}
      />
    )

  return (
    <Home
      data={data}
      update={update}
      preset={preset}
      notice={notice}
      onHistory={() => setView({ name: "history" })}
      onFavorites={() => setView({ name: "favorites" })}
      onStart={() => {
        unlock()
        setNotice("")
        setView({ name: "session", title: preset.name, config: preset.config })
      }}
    />
  )
}
