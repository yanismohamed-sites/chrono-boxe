import * as React from "react"
import { ChevronLeft, ChevronRight, Plus } from "lucide-react"

import { BottomSheet } from "@/components/app/bottom-sheet"
import { Button } from "@/components/ui/button"
import { testSound } from "./audio.ts"
import { clockText, durationText, totalMs, type Config } from "./engine.ts"
import { cn } from "@/lib/utils"
import { Primary, Quiet, Screen } from "./kit.tsx"
import { CountPanel, DurationPanel, FavoritePanel, PANEL_TITLES, type PanelName } from "./panels.tsx"
import { addPreset, isBuiltin, removePreset, SPARRING_ID, updatePreset, type Data, type Preset } from "./store.ts"

/** Hauteur d'un panneau de réglage avec son bouton « Valider », encoche du bas comprise. */
const PANEL_PX = 540

/** compact : les six tuiles du fractionné tiennent sur un petit téléphone. */
function Tile({ label, value, compact, onClick }: { label: string; value: string; compact: boolean; onClick: () => void }) {
  return (
    <Button
      variant="secondary"
      aria-haspopup="dialog"
      onClick={onClick}
      className={cn("w-full min-w-0 flex-col items-start justify-between gap-0 rounded-3xl p-4", compact ? "h-28 p-3 bas:h-21 bas:rounded-2xl bas:p-2.5" : "h-34 bas:h-26 bas:p-3")}
    >
      <span className={cn("font-medium", compact ? "text-base bas:text-[15px]" : "text-lg")}>{label}</span>{" "}
      <span className={cn("chiffres leading-none", compact ? "text-[56px] leading-none bas:text-[40px]" : "text-[68px] leading-none bas:text-[52px]")}>{value}</span>
    </Button>
  )
}

export function Home({ data, update, preset, notice, onStart, onHistory, onFavorites }: { data: Data; update: (next: Data) => void; preset: Preset; notice: string; onStart: () => void; onHistory: () => void; onFavorites: () => void }) {
  const [panel, setPanel] = React.useState<PanelName | null>(null)
  const [hint, setHint] = React.useState(false)

  // Référence stable : sinon le panneau reprend le focus à chaque rendu.
  const onOpenChange = React.useCallback((open: boolean) => {
    if (!open) setPanel(null)
  }, [])

  React.useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(false), 8000)
    return () => clearTimeout(timer)
  }, [hint])

  const index = data.presets.findIndex((p) => p.id === preset.id)
  const count = data.presets.length
  const go = (step: number) => update({ ...data, lastId: data.presets[(index + step + count) % count]!.id })
  const set = (change: Partial<Config>) => {
    update(updatePreset(data, preset.id, { config: { ...preset.config, ...change } }))
    setPanel(null)
  }
  const { effort, rest, rounds, prep, reps = 1, pause = 0 } = preset.config
  // Sparring reste à quatre réglages ; le fractionné et les favoris ont aussi les séries.
  const split = preset.id !== SPARRING_ID
  const titles = { ...PANEL_TITLES, rounds: split ? "Séries" : "Rounds" }
  const tile = (name: PanelName, value: string) => <Tile label={titles[name]} value={value} compact={split} onClick={() => setPanel(name)} />
  const total = totalMs({ ...preset.config, prep: 0 })
  const favorite = !isBuiltin(preset.id)
  // Sur un petit iPhone le panneau monte plus haut : « Valider » se voit sans défiler.
  const height = Math.min(0.94, Math.max(0.64, Math.ceil((PANEL_PX / window.innerHeight) * 100) / 100))

  return (
    <Screen>
      <h1 className="sr-only">Chrono boxe</h1>
      {/* Sous 340 px, les trois boutons ne tiennent qu'avec des marges réduites. */}
      <div className="flex h-14 shrink-0 items-center justify-between px-3 max-[340px]:px-2">
        <Quiet className="max-[340px]:px-2" onClick={onHistory}>Historique</Quiet>
        <Quiet className="max-[340px]:px-2" onClick={onFavorites}>Favoris</Quiet>
        <Quiet
          className="underline underline-offset-4 max-[340px]:px-2"
          onClick={() => {
            testSound()
            setHint(true)
          }}
        >
          Tester le son
        </Quiet>
      </div>
      <p role="status" className="min-h-6 px-5 text-center text-[15px] text-muted-foreground">
        {hint ? "Aucun son ? Couper le mode silencieux de l’iPhone." : notice}
      </p>

      <div className="flex items-center justify-between gap-2 px-3 pt-2">
        <Button variant="ghost" size="icon" aria-label="Séance précédente" disabled={count < 2} onClick={() => go(-1)} className="size-14 rounded-full [&_svg:not([class*='size-'])]:size-8">
          <ChevronLeft />
        </Button>
        <h2 aria-live="polite" className={`min-w-0 flex-1 text-balance text-center font-bold leading-tight wrap-break-word ${preset.name.length > 9 ? "text-2xl" : "text-4xl"}`}>{preset.name}</h2>
        <Button variant="ghost" size="icon" aria-label="Séance suivante" disabled={count < 2} onClick={() => go(1)} className="size-14 rounded-full [&_svg:not([class*='size-'])]:size-8">
          <ChevronRight />
        </Button>
      </div>
      <p className="mt-1 text-center text-[17px] text-muted-foreground">
        {total === null ? "Durée sans limite" : `Durée totale ${durationText(total / 1000)}`}
      </p>

      <div className={cn("grid grid-cols-2 gap-3 px-5 bas:mt-4", split ? "mt-6 bas:gap-2" : "mt-8")}>
        {tile("effort", clockText(effort))}
        {tile("rest", clockText(rest))}
        {split && tile("reps", String(reps))}
        {split && tile("pause", clockText(pause))}
        {tile("rounds", rounds === null ? "∞" : String(rounds))}
        {tile("prep", clockText(prep))}
      </div>
      <div className="mt-4 px-5 text-center bas:mt-2">
        <Quiet aria-haspopup="dialog" onClick={() => setPanel("favorite")}>
          {favorite ? "Renommer ou supprimer" : (<><Plus /> Enregistrer en favori</>)}
        </Quiet>
      </div>

      {/* Au-dessus du bouton principal, qui ne change pas de place. */}
      <p className="mt-auto pt-2 text-center">
        <a href="./mentions-legales.html" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm text-muted-foreground underline underline-offset-4 outline-none focus-visible:ring-4 focus-visible:ring-ring">
          Mentions légales
        </a>
      </p>

      <div className="sticky bottom-0 bg-background px-5 pt-3 pb-1">
        <Primary onClick={onStart}>Lancer la séance</Primary>
      </div>

      <BottomSheet
        open={panel !== null}
        onOpenChange={onOpenChange}
        title={panel ? titles[panel] : ""}
        detents={[panel === "favorite" ? 0.92 : height]}
      >
        {panel === "rounds" ? (
          <CountPanel kind={split ? "series" : "rounds"} value={rounds} onDone={(value) => set({ rounds: value })} />
        ) : panel === "reps" ? (
          <CountPanel kind="reps" value={reps} onDone={(value) => set({ reps: value ?? 1 })} />
        ) : panel === "favorite" ? (
          <FavoritePanel
            preset={preset}
            suggestion={`Favori ${count - 1}`}
            onSave={(name) => {
              update(favorite ? updatePreset(data, preset.id, { name }) : addPreset(data, name, preset.config))
              setPanel(null)
            }}
            onRemove={() => {
              update(removePreset(data, preset.id))
              setPanel(null)
            }}
          />
        ) : panel ? (
          <DurationPanel key={panel} field={panel} value={preset.config[panel] ?? 0} onDone={(value) => set({ [panel]: value })} />
        ) : null}
      </BottomSheet>
    </Screen>
  )
}
