// Garder les favoris : copie de secours (IndexedDB) et demande de stockage durable.
// Tout est facultatif : un appareil qui refuse ne doit jamais bloquer le chrono.
import { isSaved, KEY } from "./store.ts"

const TABLE = "secours"

export function deviceStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** Vrai si l'appareil refuse d'écrire (cookies bloqués, certaines navigations privées). */
export function storageBlocked(): boolean {
  try {
    window.localStorage.setItem(`${KEY}-essai`, "1")
    window.localStorage.removeItem(`${KEY}-essai`)
    return false
  } catch {
    return true
  }
}

function withTable(mode: IDBTransactionMode, run: (table: IDBObjectStore) => IDBRequest): Promise<unknown> {
  return new Promise((resolve) => {
    // Safari peut laisser une ouverture sans réponse : on n'attend pas plus d'une seconde.
    const timer = setTimeout(() => resolve(null), 1000)
    const end = (value: unknown) => {
      clearTimeout(timer)
      resolve(value)
    }
    try {
      const open = indexedDB.open(KEY, 1)
      open.onupgradeneeded = () => open.result.createObjectStore(TABLE)
      open.onerror = () => end(null)
      open.onsuccess = () => {
        const db = open.result
        try {
          const transaction = db.transaction(TABLE, mode)
          const request = run(transaction.objectStore(TABLE))
          transaction.oncomplete = () => {
            db.close()
            end(request.result)
          }
          transaction.onabort = () => {
            db.close()
            end(null)
          }
        } catch {
          db.close()
          end(null)
        }
      }
    } catch {
      end(null)
    }
  })
}

export const writeBackup = (text: string) => void withTable("readwrite", (table) => table.put(text, KEY))
const readBackup = () => withTable("readonly", (table) => table.get(KEY))

/**
 * Au lancement : si les données principales ont disparu ou sont illisibles, reprendre la copie.
 * Sinon rafraîchir la copie : elle couvre les favoris d'avant, et un changement suivi d'une fermeture immédiate.
 */
export async function restore(storage: Pick<Storage, "getItem" | "setItem"> | undefined, read = readBackup, write = writeBackup) {
  try {
    if (!storage) return
    const saved = storage.getItem(KEY)
    if (saved !== null && isSaved(saved)) return write(saved)
    const copy = await read()
    if (typeof copy === "string" && isSaved(copy)) storage.setItem(KEY, copy)
  } catch {
    /* Pas de copie utilisable : l'application démarre comme au premier jour. */
  }
}

let asked = false
/** Demande à l'appareil de ne pas effacer les données de lui-même. Sans effet s'il ne sait pas le faire. */
export function askToKeep() {
  if (asked) return
  asked = true
  try {
    navigator.storage?.persist?.()?.catch(() => {})
  } catch {
    /* Non pris en charge. */
  }
}
