import * as React from "react"

import { unlock } from "./audio.ts"
import type { Config } from "./engine.ts"
import { History } from "./history.tsx"
import { Home } from "./home.tsx"
import { Session } from "./session.tsx"
import { addSession, load, save, type Data, type Session as Saved } from "./store.ts"

const storage = () => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

type View = { name: "home" } | { name: "history" } | { name: "session"; title: string; config: Config }

export function App() {
  const [data, setData] = React.useState<Data>(() => load(storage()))
  const [view, setView] = React.useState<View>({ name: "home" })
  const [notice, setNotice] = React.useState("")
  const preset = data.presets.find((p) => p.id === data.lastId) ?? data.presets[0]!

  const update = React.useCallback((next: Data) => {
    setData(next)
    setNotice(save(storage(), next) ? "" : "Enregistrement impossible sur cet appareil.")
  }, [])

  const keep = (session: Saved) => update(addSession(data, session))

  if (view.name === "session")
    return (
      <Session
        name={view.title}
        config={view.config}
        onFinish={keep}
        onExit={(session) => {
          if (session) {
            keep(session)
            setNotice("Séance enregistrée dans l’historique.")
          }
          setView({ name: "home" })
        }}
      />
    )

  if (view.name === "history") return <History data={data} update={update} onBack={() => setView({ name: "home" })} />

  return (
    <Home
      data={data}
      update={update}
      preset={preset}
      notice={notice}
      onHistory={() => setView({ name: "history" })}
      onStart={() => {
        unlock()
        setNotice("")
        setView({ name: "session", title: preset.name, config: preset.config })
      }}
    />
  )
}
