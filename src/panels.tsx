// Réglages en panneaux bas : un seul panneau ouvert à la fois, rien d'empilé.
import * as React from "react"
import { Minus, Plus } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { clockText, LIMITS, parseClock, type Config } from "./engine.ts"
import { Choices, Primary, Quiet, Round } from "./kit.tsx"
import { cleanName, isBuiltin, type Preset } from "./store.ts"

export type PanelName = keyof Config | "favorite"

export const PANEL_TITLES: Record<PanelName, string> = {
  effort: "Effort",
  rest: "Repos",
  rounds: "Rounds",
  prep: "Préparation",
  reps: "Répétitions",
  pause: "Pause globale",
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

const CHIPS = { effort: [60, 120, 180, 300], rest: [15, 30, 60, 120], prep: [0, 5, 10, 15], pause: [0, 60, 120, 180] }
const DONE = { effort: "Valider l’effort", rest: "Valider le repos", prep: "Valider la préparation", pause: "Valider la pause" }
const TYPING = "Toucher le nombre pour le saisir, 130 donne 1:30."

export function DurationPanel({ field, value, onDone }: { field: keyof typeof CHIPS; value: number; onDone: (value: number) => void }) {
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
        options={CHIPS[field].map((s) => [String(s), field === "prep" ? `${s} s` : field === "pause" && s === 0 ? "Aucune" : clockText(s)])}
        onChange={(v) => {
          setCurrent(Number(v))
          setDraft(null)
        }}
      />
      <p className="text-center text-[15px] text-muted-foreground">{field === "pause" ? "Remplace le dernier repos de la série." : TYPING}</p>
      <Primary onClick={() => onDone(result)}>{DONE[field]}</Primary>
    </div>
  )
}

const COUNTS = {
  rounds: { label: "Rounds", field: "rounds", chips: [3, 6, 8, 12], fallback: 12, unlimitable: true, hint: "", done: "Valider les rounds" },
  series: { label: "Séries", field: "rounds", chips: [2, 3, 4, 6], fallback: 3, unlimitable: true, hint: "", done: "Valider les séries" },
  reps: { label: "Répétitions", field: "reps", chips: [2, 4, 6, 8], fallback: 4, unlimitable: false, hint: "Efforts enchaînés dans chaque série.", done: "Valider les répétitions" },
} as const

/** Un nombre entier : rounds, séries ou répétitions. null : sans limite. */
export function CountPanel({ kind, value, onDone }: { kind: keyof typeof COUNTS; value: number | null; onDone: (value: number | null) => void }) {
  const { label, field, chips, fallback, unlimitable, hint, done } = COUNTS[kind]
  const [unlimited, setUnlimited] = React.useState(value === null)
  const [current, setCurrent] = React.useState(value ?? fallback)
  const [draft, setDraft] = React.useState<string | null>(null)

  const typed = draft !== null && /^\d{1,3}$/.test(draft.trim()) ? Number(draft) : null
  const result = typed === null ? current : clampTo(field, typed)
  const commit = () => {
    setCurrent(result)
    setDraft(null)
  }

  return (
    <div className="space-y-5 pt-2">
      <BigNumber
        label={label}
        text={unlimited ? "∞" : (draft ?? String(current))}
        disabled={unlimited}
        onText={setDraft}
        onBlur={commit}
        onStep={(d) => {
          setCurrent(clampTo(field, result + d))
          setDraft(null)
        }}
      />
      <Choices
        label={`${label} : valeurs courantes`}
        value={unlimited ? "" : String(result)}
        options={chips.map((n) => [String(n), String(n)])}
        onChange={(v) => {
          setUnlimited(false)
          setCurrent(Number(v))
          setDraft(null)
        }}
      />
      {hint && <p className="text-center text-[15px] text-muted-foreground">{hint}</p>}
      {unlimitable && (
        <label className="flex h-12 items-center justify-between text-lg font-medium">
          Sans limite
          <Switch checked={unlimited} onCheckedChange={setUnlimited} className="h-8 w-14 [&>span]:size-6.5 aria-checked:[&>span]:translate-x-6" />
        </label>
      )}
      <Primary onClick={() => onDone(unlimited ? null : result)}>{done}</Primary>
    </div>
  )
}

export function FavoritePanel({ preset, suggestion, onSave, onRemove }: { preset: Preset; suggestion: string; onSave: (name: string) => void; onRemove: () => void }) {
  const existing = !isBuiltin(preset.id)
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
