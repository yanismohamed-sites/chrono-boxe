import * as React from "react"
import { Check, ChevronLeft, Pencil } from "lucide-react"

import { BottomSheet } from "@/components/app/bottom-sheet"
import { Button } from "@/components/ui/button"
import { clockText, durationText, hasSeries, totalMs, type Config } from "./engine.ts"
import { Quiet, Screen } from "./kit.tsx"
import { FavoritePanel } from "./panels.tsx"
import { isBuiltin, removePreset, updatePreset, type Data, type Preset } from "./store.ts"

const PAGE = 6

/** Résumé d'un chrono : sa structure, puis sa durée totale. */
export function structureText(c: Config) {
  const series = hasSeries(c)
  const word = series ? "série" : "round"
  const count = c.rounds === null ? (series ? "Séries sans limite" : "Rounds sans limite") : `${c.rounds} ${word}${c.rounds > 1 ? "s" : ""}`
  if (!series) return count
  const reps = c.reps ?? 1
  const pause = c.pause ? `pause ${clockText(c.pause)}` : "sans pause"
  return `${count} de ${reps}, ${pause}`
}

const totalText = (c: Config) => {
  const total = totalMs({ ...c, prep: 0 })
  return total === null ? "Durée sans limite" : `Durée ${durationText(total / 1000)}`
}

export function Favorites({ data, update, selected, notice, onChoose, onBack }: { data: Data; update: (next: Data) => void; selected: string; notice: string; onChoose: (id: string) => void; onBack: () => void }) {
  const [managed, setManaged] = React.useState<string | null>(null)
  const [shown, setShown] = React.useState(PAGE)
  const header = React.useRef<HTMLElement>(null)
  // Référence stable : sinon le panneau reprend le focus à chaque rendu.
  const onOpenChange = React.useCallback((open: boolean) => {
    if (!open) setManaged(null)
  }, [])

  const preset = data.presets.find((p) => p.id === managed)
  const favorites = data.presets.filter((p) => !isBuiltin(p.id))
  // Le chrono choisi reste toujours visible, même au-delà de la première page.
  const count = Math.max(shown, favorites.findIndex((p) => p.id === selected) + 1)

  const list = (presets: Preset[], label: string) => (
    <ul aria-label={label} className="space-y-2 px-3">
      {presets.map((p) => (
        <li key={p.id} className="flex items-center gap-1 rounded-2xl bg-secondary">
          <Button
            variant="ghost"
            aria-current={p.id === selected ? "true" : undefined}
            onClick={() => onChoose(p.id)}
            className="h-auto min-h-17 min-w-0 flex-1 justify-between gap-3 whitespace-normal rounded-2xl px-3 py-3 text-left"
          >
            <span className="min-w-0">
              <span className="block text-lg font-semibold leading-tight wrap-break-word">{p.name}</span>
              <span className="mt-1 block text-[15px] font-normal leading-snug text-muted-foreground">
                Effort {clockText(p.config.effort)}, repos {clockText(p.config.rest)}
              </span>
              <span className="block text-[15px] font-normal leading-snug text-muted-foreground">{structureText(p.config)}</span>
              <span className="block text-[15px] font-normal leading-snug text-muted-foreground">{totalText(p.config)}</span>
            </span>
            {p.id === selected && (
              <span className="flex shrink-0 items-center gap-1 text-[15px]">
                <Check aria-hidden="true" /> Choisi
              </span>
            )}
          </Button>
          {!isBuiltin(p.id) && (
            <Button variant="ghost" size="icon" aria-label={`Modifier ${p.name}`} aria-haspopup="dialog" onClick={() => setManaged(p.id)} className="mr-1 size-12 shrink-0 rounded-full">
              <Pencil />
            </Button>
          )}
        </li>
      ))}
    </ul>
  )

  return (
    <Screen className="pb-6">
      <header ref={header} className="flex h-16 shrink-0 items-center gap-1 px-2">
        <Button autoFocus variant="ghost" size="icon" aria-label="Retour à l’accueil" onClick={onBack} className="size-12 rounded-full [&_svg:not([class*='size-'])]:size-7">
          <ChevronLeft />
        </Button>
        <h1 className="text-2xl font-semibold">Favoris</h1>
      </header>
      <p role="status" className="px-5 text-center text-[15px] text-muted-foreground">{notice}</p>

      {favorites.length > 0 ? (
        <>
          {list(favorites.slice(0, count), "Mes chronos")}
          {favorites.length > count && (
            <div className="mt-2 px-5">
              <Quiet className="w-full" onClick={() => setShown(count + PAGE)}>Afficher plus</Quiet>
            </div>
          )}
        </>
      ) : (
        <p className="px-5 py-6 text-center text-[17px] text-muted-foreground">
          Aucun favori. Régler un chrono puis toucher « Enregistrer en favori ».
        </p>
      )}
      <h2 className="px-5 pt-6 pb-2 text-lg font-semibold">Chronos de base</h2>
      {list(data.presets.filter((p) => isBuiltin(p.id)), "Chronos de base")}

      <BottomSheet open={preset !== undefined} onOpenChange={onOpenChange} title="Favori" detents={[0.92]}>
        {preset && (
          <FavoritePanel
            preset={preset}
            suggestion={preset.name}
            onSave={(name) => {
              update(updatePreset(data, preset.id, { name }))
              setManaged(null)
            }}
            onRemove={() => {
              update(removePreset(data, preset.id))
              setManaged(null)
              // La ligne disparaît avec son crayon : le clavier revient en haut de la liste.
              requestAnimationFrame(() => header.current?.querySelector("button")?.focus())
            }}
          />
        )}
      </BottomSheet>
    </Screen>
  )
}
