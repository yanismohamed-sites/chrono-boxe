import * as React from "react"
import { ChevronLeft } from "lucide-react"

import { Button } from "@/components/ui/button"
import { durationText } from "./engine.ts"
import { Primary, Quiet, Screen } from "./kit.tsx"
import { clearHistory, removeSession, type Data, type Session } from "./store.ts"

const PAGE = 6

export function dayText(date: number, now = Date.now()) {
  const sameYear = new Date(date).getFullYear() === new Date(now).getFullYear()
  const text = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: sameYear ? undefined : "numeric" }).format(date)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function roundsText({ rounds, planned, unit }: Pick<Session, "rounds" | "planned" | "unit">) {
  const one = unit === "efforts" ? "effort" : "round"
  if (rounds === 0) return `${one === "effort" ? "Effort" : "Round"} 1 interrompu`
  const word = rounds > 1 ? `${one}s` : one
  return planned !== null && rounds < planned ? `${rounds} ${word} sur ${planned}` : `${rounds} ${word}`
}

export function History({ data, update, onBack }: { data: Data; update: (next: Data) => void; onBack: () => void }) {
  const [shown, setShown] = React.useState(PAGE)
  const [open, setOpen] = React.useState<string | null>(null)
  const [confirming, setConfirming] = React.useState(false)
  return (
    <Screen>
      <header className="flex h-16 shrink-0 items-center gap-1 px-2">
        <Button autoFocus variant="ghost" size="icon" aria-label="Retour à l’accueil" onClick={onBack} className="size-12 rounded-full [&_svg:not([class*='size-'])]:size-7">
          <ChevronLeft />
        </Button>
        <h1 className="text-2xl font-semibold">Historique</h1>
      </header>

      {data.history.length === 0 ? (
        <p className="px-5 pt-10 text-center text-[17px] text-muted-foreground">Aucune séance enregistrée.</p>
      ) : (
        <>
          <ul className="space-y-1 px-2">
            {data.history.slice(0, shown).map((s) => (
              <li key={s.id} className={open === s.id ? "rounded-2xl bg-secondary" : undefined}>
                <Button
                  variant="ghost"
                  aria-expanded={open === s.id}
                  onClick={() => setOpen(open === s.id ? null : s.id)}
                  className="h-auto min-h-17 w-full justify-between gap-3 whitespace-normal rounded-2xl px-3 py-2.5 text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-lg font-semibold leading-tight">{s.name}</span>
                    <span className="mt-1 block text-[15px] font-normal leading-tight text-muted-foreground">{dayText(s.date)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-lg font-semibold leading-tight tabular-nums">{durationText(s.durationMs / 1000)}</span>
                    <span className="mt-1 block text-[15px] font-normal leading-tight text-muted-foreground">{roundsText(s)}</span>
                  </span>
                </Button>
                {open === s.id && (
                  <Quiet className="mx-1 mb-1 text-destructive-text" onClick={() => update(removeSession(data, s.id))}>
                    Supprimer cette séance
                  </Quiet>
                )}
              </li>
            ))}
          </ul>
          {data.history.length > shown && (
            <div className="mt-2 px-5">
              <Quiet className="w-full" onClick={() => setShown(shown + PAGE)}>Afficher plus</Quiet>
            </div>
          )}
          <div className="mt-auto px-5 pt-6">
            {confirming ? (
              <div role="group" aria-label="Confirmer" className="space-y-2">
                <p className="text-center text-[17px]">Effacer toutes les séances ?</p>
                <Primary variant="destructive" onClick={() => { update(clearHistory(data)); setConfirming(false) }}>Vider l’historique</Primary>
                <Quiet autoFocus className="w-full" onClick={() => setConfirming(false)}>Annuler</Quiet>
              </div>
            ) : (
              <Quiet className="w-full text-muted-foreground" onClick={() => setConfirming(true)}>Vider l’historique</Quiet>
            )}
          </div>
        </>
      )}
    </Screen>
  )
}
