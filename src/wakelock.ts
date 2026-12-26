// Garde l'écran allumé pendant la séance, quand le téléphone le permet.
import * as React from "react"

export function useWakeLock(active: boolean) {
  React.useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false

    const request = async () => {
      if (stopped || document.visibilityState !== "visible" || (lock && !lock.released)) return
      try {
        const next = await navigator.wakeLock.request("screen")
        if (stopped) void next.release().catch(() => {})
        else lock = next
      } catch {
        /* Refusé (batterie faible, navigateur) : la séance continue. */
      }
    }

    void request()
    document.addEventListener("visibilitychange", request)
    return () => {
      stopped = true
      document.removeEventListener("visibilitychange", request)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
