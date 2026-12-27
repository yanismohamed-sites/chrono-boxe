// Favoris et historique, gardés sur l'appareil. Aucune donnée ne quitte le téléphone.
import { LIMITS, type Config } from "./engine.ts"

export const KEY = "chrono-boxe"
export const HISTORY_MAX = 200
export const SPARRING_ID = "sparring"
export const LIBRE_ID = "libre"

export type Preset = { id: string; name: string; config: Config }

export type Session = {
  id: string
  name: string
  /** Date de début, en millisecondes. */
  date: number
  durationMs: number
  /** Rounds finis, ou efforts finis quand la séance a des séries. */
  rounds: number
  planned: number | null
  unit?: "efforts"
}

export type Data = { presets: Preset[]; lastId: string; history: Session[] }

export const sparring = (): Preset => ({
  id: SPARRING_ID,
  name: "Sparring",
  config: { effort: 180, rest: 60, rounds: 12, prep: 10 },
})

/** Les deux séances livrées avec l'application : réglables, jamais supprimables. */
export const builtins = (): Preset[] => [
  sparring(),
  { id: LIBRE_ID, name: "Fractionné libre", config: { effort: 30, rest: 30, rounds: 3, prep: 10, reps: 4, pause: 60 } },
]

/* « Fractionné libre » d'avant les séries. S'il n'a jamais été réglé, il prend les nouvelles valeurs. */
const OLD_LIBRE: Config = { effort: 30, rest: 30, rounds: 10, prep: 10 }
const untouchedLibre = (p: Preset) =>
  p.id === LIBRE_ID &&
  p.config.reps === undefined &&
  p.config.pause === undefined &&
  (["effort", "rest", "rounds", "prep"] as const).every((key) => p.config[key] === OLD_LIBRE[key])

export const isBuiltin = (id: string) => id === SPARRING_ID || id === LIBRE_ID

export const initialData = (): Data => ({ presets: builtins(), lastId: SPARRING_ID, history: [] })

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback

export function cleanConfig(raw: Partial<Config> | undefined): Config {
  const base = sparring().config
  const config: Config = {
    effort: clamp(raw?.effort, LIMITS.effort, base.effort),
    rest: clamp(raw?.rest, LIMITS.rest, base.rest),
    rounds: raw?.rounds === null ? null : clamp(raw?.rounds, LIMITS.rounds, base.rounds!),
    prep: clamp(raw?.prep, LIMITS.prep, base.prep),
  }
  // Les séances sans séries (Sparring, anciens favoris) gardent leur forme.
  if (raw?.reps !== undefined) config.reps = clamp(raw.reps, LIMITS.reps, 1)
  if (raw?.pause !== undefined) config.pause = clamp(raw.pause, LIMITS.pause, 0)
  return config
}

export const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, 24)

/** Relit des données enregistrées sans jamais faire confiance à leur forme. */
export function parseData(text: string | null): Data {
  if (!text) return initialData()
  try {
    const raw = JSON.parse(text)
    const saved: Preset[] = (Array.isArray(raw.presets) ? raw.presets : [])
      .filter((p: Preset) => p && typeof p.id === "string" && typeof p.name === "string" && cleanName(p.name))
      .map((p: Preset) => ({ id: p.id, name: cleanName(p.name), config: cleanConfig(p.config) }))
      .filter((p: Preset) => !untouchedLibre(p))
    const presets = [
      ...builtins().map((b) => ({ ...b, config: saved.find((p) => p.id === b.id)?.config ?? b.config })),
      ...saved.filter((p) => !isBuiltin(p.id)),
    ]
    const history: Session[] = (Array.isArray(raw.history) ? raw.history : [])
      .filter(
        (s: Session) =>
          s &&
          typeof s.id === "string" &&
          typeof s.name === "string" &&
          [s.date, s.durationMs, s.rounds].every(Number.isFinite)
      )
      .slice(0, HISTORY_MAX)
    const lastId = presets.some((p) => p.id === raw.lastId) ? raw.lastId : SPARRING_ID
    return { presets, lastId, history }
  } catch {
    return initialData()
  }
}

export const serialize = (data: Data) => JSON.stringify({ version: 1, ...data })

/** Vrai si le texte ressemble à des données enregistrées par l'application. */
export function isSaved(text: string | null): boolean {
  try {
    return Array.isArray(JSON.parse(text ?? "null")?.presets)
  } catch {
    return false
  }
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">

export function load(storage: Storage | undefined): Data {
  try {
    return parseData(storage?.getItem(KEY) ?? null)
  } catch {
    return initialData()
  }
}

/** Renvoie faux si l'appareil refuse d'écrire (navigation privée, stockage plein). */
export function save(storage: Storage | undefined, data: Data): boolean {
  try {
    if (!storage) return false
    storage.setItem(KEY, serialize(data))
    return true
  } catch {
    return false
  }
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

export function addPreset(data: Data, name: string, config: Config, id = newId()): Data {
  const preset = { id, name: cleanName(name), config: cleanConfig(config) }
  return preset.name ? { ...data, presets: [...data.presets, preset], lastId: id } : data
}

export function updatePreset(data: Data, id: string, change: Partial<Omit<Preset, "id">>): Data {
  return {
    ...data,
    presets: data.presets.map((p) =>
      p.id === id
        ? {
            id,
            name: (change.name !== undefined && cleanName(change.name)) || p.name,
            config: change.config ? cleanConfig(change.config) : p.config,
          }
        : p
    ),
  }
}

export function removePreset(data: Data, id: string): Data {
  if (isBuiltin(id)) return data
  const index = data.presets.findIndex((p) => p.id === id)
  if (index < 0) return data
  const presets = data.presets.filter((p) => p.id !== id)
  return { ...data, presets, lastId: data.lastId === id ? presets[index - 1]!.id : data.lastId }
}

export const addSession = (data: Data, session: Session): Data => ({
  ...data,
  history: [session, ...data.history].slice(0, HISTORY_MAX),
})

export const removeSession = (data: Data, id: string): Data => ({
  ...data,
  history: data.history.filter((s) => s.id !== id),
})

export const clearHistory = (data: Data): Data => ({ ...data, history: [] })
