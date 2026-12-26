// Réglages en panneaux bas : un seul panneau ouvert à la fois, rien d'empilé.
import * as React from "react"
import { Minus, Plus } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { clockText, LIMITS, parseClock, type Config } from "./engine.ts"
import { Choices, Primary, Quiet, Round } from "./kit.tsx"
import { cleanName, SPARRING_ID, type Preset } from "./store.ts"

export type PanelName = keyof Config | "favorite"

export const PANEL_TITLES: Record<PanelName, string> = {
  effort: "Effort",
  rest: "Repos",
  rounds: "Rounds",
  prep: "Préparation",
  favorite: "Favori",
}

const clampTo = (field: keyof typeof LIMITS, value: number) =>
  Math.min(LIMITS[field].max, Math.max(LIMITS[field].min, value))

/** Grand nombre réglable au doigt (− et +) ou au clavier en le touchant. */
function BigNumber({ label, text, onText, onBlur, onStep, disabled }: { label: string; text: string; onText: (t: string) => void; onBlur: () => void; onStep: (direction: -1 | 1) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Round aria-label={`Diminuer : ${label}`} onClick={() => onStep(-1)} disabled={disabled}>
        <Minus />
      </Round>
      <Input
        aria-label={`${label}, saisie au clavier`}
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        disabled={disabled}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onText(e.currentTarget.value)}
        onBlur={onBlur}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="chiffres h-32 min-w-0 flex-1 border-0 bg-transparent p-0 text-center text-[104px] leading-none shadow-none md:text-[104px] dark:bg-transparent"
      />
      <Round aria-label={`Augmenter : ${label}`} onClick={() => onStep(1)} disabled={disabled}>
        <Plus />
      </Round>
    </div>
  )
}

const CHIPS = { effort: [60, 120, 180, 300], rest: [15, 30, 60, 120], prep: [0, 5, 10, 15] }

export function DurationPanel({ field, value, onDone }: { field: "effort" | "rest" | "prep"; value: number; onDone: (value: number) => void }) {
  const [current, setCurrent] = React.useState(value)
  const [draft, setDraft] = React.useState<string | null>(null)

  const typed = draft === null ? null : parseClock(draft)
  const result = typed === null ? current : clampTo(field, typed)
  const commit = () => {
    setCurrent(result)
    setDraft(null)
  }
  const step = (direction: -1 | 1) => {
    // Pas de 5 s jusqu'à 2 min, de 15 s au-delà.
    const size = direction > 0 ? (result >= 120 ? 15 : 5) : result > 120 ? 15 : 5
    setCurrent(clampTo(field, (direction > 0 ? Math.floor(result / size) + 1 : Math.ceil(result / size) - 1) * size))
    setDraft(null)
  }
  const label = PANEL_TITLES[field]

  return (
    <div className="space-y-5 pt-2">
      <BigNumber label={label} text={draft ?? clockText(current)} onText={setDraft} onBlur={commit} onStep={step} />
      <Choices
        label={`${label} : valeurs courantes`}
        value={String(result)}
        options={CHIPS[field].map((s) => [String(s), field === "prep" ? `${s} s` : clockText(s)])}
        onChange={(v) => {
          setCurrent(Number(v))
          setDraft(null)
        }}
      />
      <p className="text-center text-[15px] text-muted-foreground">Toucher le nombre pour le saisir, 130 donne 1:30.</p>
      <Primary onClick={() => onDone(result)}>Valider {field === "prep" ? "la préparation" : field === "rest" ? "le repos" : "l’effort"}</Primary>
    </div>
  )
}

export function RoundsPanel({ value, onDone }: { value: number | null; onDone: (value: number | null) => void }) {
  const [unlimited, setUnlimited] = React.useState(value === null)
  const [current, setCurrent] = React.useState(value ?? 12)
  const [draft, setDraft] = React.useState<string | null>(null)

  const typed = draft !== null && /^\d{1,3}$/.test(draft.trim()) ? Number(draft) : null
  const result = typed === null ? current : clampTo("rounds", typed)
  const commit = () => {
    setCurrent(result)
    setDraft(null)
  }

  return (
    <div className="space-y-5 pt-2">
      <BigNumber
        label="Rounds"
        text={unlimited ? "∞" : (draft ?? String(current))}
        disabled={unlimited}
        onText={setDraft}
        onBlur={commit}
        onStep={(d) => {
          setCurrent(clampTo("rounds", result + d))
          setDraft(null)
        }}
      />
      <Choices
        label="Rounds : valeurs courantes"
        value={unlimited ? "" : String(result)}
        options={["3", "6", "8", "12"].map((n) => [n, n])}
        onChange={(v) => {
          setUnlimited(false)
          setCurrent(Number(v))
          setDraft(null)
        }}
      />
      <label className="flex h-12 items-center justify-between text-lg font-medium">
        Sans limite
        <Switch checked={unlimited} onCheckedChange={setUnlimited} className="h-8 w-14 [&>span]:size-6.5 aria-checked:[&>span]:translate-x-6" />
      </label>
      <Primary onClick={() => onDone(unlimited ? null : result)}>Valider les rounds</Primary>
    </div>
  )
}

export function FavoritePanel({ preset, suggestion, onSave, onRemove }: { preset: Preset; suggestion: string; onSave: (name: string) => void; onRemove: () => void }) {
  const existing = preset.id !== SPARRING_ID
  const [name, setName] = React.useState(existing ? preset.name : suggestion)
  const [confirming, setConfirming] = React.useState(false)
  const ready = cleanName(name) !== ""

  return (
    <form
      className="space-y-5 pt-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSave(name)
      }}
    >
      <label className="block text-lg font-medium">
        Nom du favori
        <Input
          value={name}
          maxLength={24}
          autoComplete="off"
          enterKeyHint="done"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.currentTarget.value)}
          className="mt-2 h-14 rounded-xl px-4 text-lg md:text-lg"
        />
      </label>
      {confirming ? (
        <div role="group" aria-label="Confirmer la suppression" className="space-y-2">
          <p className="text-center text-[17px]">Supprimer « {preset.name} » ?</p>
          <Primary type="button" variant="destructive" onClick={onRemove}>Supprimer</Primary>
          <Quiet type="button" className="w-full" onClick={() => setConfirming(false)}>Garder le favori</Quiet>
        </div>
      ) : (
        <div className="space-y-2">
          <Primary type="submit" disabled={!ready}>{existing ? "Enregistrer le nom" : "Enregistrer le favori"}</Primary>
          {existing && (
            <Quiet type="button" className="w-full text-destructive-text" onClick={() => setConfirming(true)}>
              Supprimer le favori
            </Quiet>
          )}
        </div>
      )}
    </form>
  )
}
