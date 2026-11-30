import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import type { PatienceSummary, TagPatience } from '../types'

interface PatienceState {
  patience: PatienceSummary | null
  /** Use a summary a patience call returned. */
  set: (s: PatienceSummary) => void
  refresh: () => Promise<void>
}

const PatienceContext = createContext<PatienceState | null>(null)

// Interest keeps compounding on debt, so re-read the balance now and then.
const REFRESH_MS = 5 * 60_000

export function PatienceProvider({ children }: { children: ReactNode }) {
  const [patience, setPatience] = useState<PatienceSummary | null>(null)

  const refresh = useCallback(async () => {
    try {
      setPatience(await api.patience())
    } catch (e) {
      console.error('Could not load patience', e)
    }
  }, [])

  useEffect(() => {
    // Checking the app costs a point. The server only charges once per 15 minutes,
    // so refreshes and quick tab switches count as the same visit.
    const open = () =>
      api
        .patienceOpen()
        .then(setPatience)
        .catch((e) => console.error('Could not record the visit', e))
    open()
    const onVisible = () => document.visibilityState === 'visible' && open()
    document.addEventListener('visibilitychange', onVisible)
    const t = setInterval(refresh, REFRESH_MS)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return <PatienceContext.Provider value={{ patience, set: setPatience, refresh }}>{children}</PatienceContext.Provider>
}

export function usePatience(): PatienceState {
  const ctx = useContext(PatienceContext)
  if (!ctx) throw new Error('usePatience must be used inside PatienceProvider')
  return ctx
}

/** Same curve as the backend (app/patience.py): climb to the climax, then fall past it. */
export function parabola(p: TagPatience, minutes: number | null | undefined): number {
  if (p.mode !== 'parabola') return p.points
  const m = minutes == null ? p.idealMinutes : Math.max(0, minutes)
  const v = m <= p.idealMinutes ? p.points * (1 - ((p.idealMinutes - m) / p.idealMinutes) ** 2) : p.points * (1 - ((m - p.idealMinutes) / p.widthMinutes) ** 2)
  return Math.round(Math.max(v, -3 * Math.abs(p.points)) * 10) / 10
}

/** "Peaks at +2 after 30 min, back to 0 by 90 min, then costs you." */
export function curveText(p: TagPatience): string {
  return `Peaks at ${fmtPoints(p.points)} after ${p.idealMinutes} min, back to 0 by ${p.idealMinutes + p.widthMinutes} min, then costs you.`
}

/** "+2", "-3.5", "0" */
export function fmtPoints(n: number): string {
  const r = Math.round(n * 10) / 10
  return r > 0 ? `+${r}` : `${r}`
}

// ---------- withdrawals (same as app/patience.py - keep them in step) ----------

/**
 * How much patience you feel you're getting follows a negative parabola. At the peak you
 * feel fine; either side of it (not enough yet, or past it and wearing off) is withdrawal.
 * `w` is -1..1: 0 = the peak, the sign says which side. Withdrawals bend every estimate
 * exponentially: near the peak gains get a slight boost and costs are a bit less; the
 * deeper you go, the less gains give and the more costs take.
 */
export const WITHDRAWAL_PEAK = 0.1 // within this of the peak you're fine
export const WITHDRAWAL_RATE = 1.8

export function withdrawalFactor(amount: number, w: number | null | undefined): number {
  if (w == null) return 1
  const x = WITHDRAWAL_RATE * (Math.min(1, Math.abs(w)) - WITHDRAWAL_PEAK)
  return amount >= 0 ? Math.exp(-x) : Math.exp(x)
}

/** Your estimate after withdrawals (rounded like the server). */
export function withWithdrawal(amount: number, w: number | null | undefined): number {
  return Math.round(amount * withdrawalFactor(amount, w) * 10) / 10
}

/** "Feeling fine", "Mild withdrawal", ... */
export function withdrawalWord(w: number): string {
  const a = Math.abs(w)
  if (a <= WITHDRAWAL_PEAK) return 'Feeling fine'
  if (a < 0.35) return 'Mild withdrawal'
  if (a < 0.7) return 'In withdrawal'
  return 'Deep withdrawal'
}

/** "×1.2" */
export const fmtFactor = (f: number) => `×${f >= 10 ? Math.round(f) : Math.round(f * 100) / 100}`
