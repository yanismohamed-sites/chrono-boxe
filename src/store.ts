// Favoris et historique, gardés sur l'appareil. Aucune donnée ne quitte le téléphone.
import { LIMITS, type Config } from "./engine.ts"

export const KEY = "chrono-boxe"
export const HISTORY_MAX = 200
export const SPARRING_ID = "sparring"

export type Preset = { id: string; name: string; config: Config }

export type Session = {
  id: string
  name: string
  /** Date de début, en millisecondes. */
  date: number
  durationMs: number
  rounds: number
  planned: number | null
}

export type Data = { presets: Preset[]; lastId: string; history: Session[] }

export const sparring = (): Preset => ({
  id: SPARRING_ID,
  name: "Sparring",
  config: { effort: 180, rest: 60, rounds: 12, prep: 10 },
})

export const initialData = (): Data => ({ presets: [sparring()], lastId: SPARRING_ID, history: [] })

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback

export function cleanConfig(raw: Partial<Config> | undefined): Config {
  const base = sparring().config
  return {
    effort: clamp(raw?.effort, LIMITS.effort, base.effort),
    rest: clamp(raw?.rest, LIMITS.rest, base.rest),
    rounds: raw?.rounds === null ? null : clamp(raw?.rounds, LIMITS.rounds, base.rounds!),
    prep: clamp(raw?.prep, LIMITS.prep, base.prep),
  }
}

export const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, 24)

/** Relit des données enregistrées sans jamais faire confiance à leur forme. */
export function parseData(text: string | null): Data {
  if (!text) return initialData()
  try {
    const raw = JSON.parse(text)
    const presets: Preset[] = (Array.isArray(raw.presets) ? raw.presets : [])
      .filter((p: Preset) => p && typeof p.id === "string" && typeof p.name === "string" && cleanName(p.name))
      .map((p: Preset) => ({ id: p.id, name: cleanName(p.name), config: cleanConfig(p.config) }))
    if (!presets.some((p) => p.id === SPARRING_ID)) presets.unshift(sparring())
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
    storage.setItem(KEY, JSON.stringify({ version: 1, ...data }))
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
  if (id === SPARRING_ID) return data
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
