import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type Taken } from '../lib/api'
import { useAuth } from '../lib/auth'
import { addDays, fmtTime, isoDate, nowHM, prettyDate } from '../lib/dates'
import { SourceTag, KindBadge, StorylineLegend, SwitchTag, TimelineBadge, calendarNote, optionColor } from '../components/Adventure'
import TimelineMap from '../components/TimelineMap'
import RevisePanel from '../components/RevisePanel'
import { currentTimeline, hasTimelines, pathChapters, timelineById } from '../lib/path'
import StorylineLanes from '../components/StorylineLanes'
import ViewToggle, { useDayView } from '../components/ViewToggle'
import { SleepCard } from '../components/Sleep'
import { PatienceCheckIn, type CheckInResult, type CheckInTarget } from '../components/Patience'
import { usePatience, withWithdrawal } from '../lib/patience'
import type { Chapter, DayPlan } from '../types'

const CAL_MSG: Record<string, string> = {
  created: 'Added to your Google Calendar ✓',
  existing: "It's already on your calendar ✓",
  not_connected: 'Chosen. Link your Google Calendar in Settings to auto-schedule.',
  no_writable: 'Chosen. Your linked calendars are all view-only - let CYOA edit one in Settings to auto-schedule.',
  skipped: 'Chosen.',
}

/**
 * What a + between `prev` and `next` interrupts: whichever of them is happening right now,
 * else the chapter above it (the first chapter, for the + at the top). It came up now if
 * that chapter is under way, otherwise when the chapter starts.
 */
function cameUp(prev: Chapter | undefined, next: Chapter | undefined, now: string | null): { during: Chapter; start: string } | null {
  const running = [prev, next].find((c) => c && now && c.start <= now && now < c.end)
  const during = running ?? prev ?? next
  if (!during) return null
  return { during, start: running && now ? now : during.start }
}

export default function Today() {
  const { settings } = useAuth()
  const [params, setParams] = useSearchParams()
  const date = params.get('date') ?? isoDate()
  const focusId = params.get('chapter')
  const [plan, setPlan] = useState<DayPlan | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [now, setNow] = useState(nowHM())
  const [expanded, setExpanded] = useState<string | null>(null)
  const [view, setView] = useDayView()
  const [showRevise, setShowRevise] = useState(false)
  // A path waiting on its patience check-in: before you start it, or after it's done. It can
  // also be "Something else" in a chapter, or a chapter of your own (the + between chapters).
  const [pending, setPending] = useState<{ target: CheckInTarget; phase: 'before' | 'after' } | null>(null)
  const { patience, set: setPatience, refresh: refreshPatience } = usePatience()
  const toggleRevise = () => {
    const open = !showRevise
    setShowRevise(open)
    if (open) setTimeout(() => document.getElementById('revise-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  useEffect(() => {
    const t = setInterval(() => setNow(nowHM()), 30_000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    setPlan(undefined)
    setExpanded(null)
    api
      .day(date)
      .then(setPlan)
      .catch((e) => {
        setError(e.message)
        setPlan(null)
      })
  }, [date])

  const isToday = date === isoDate()
  const branching = plan ? hasTimelines(plan) : false
  // With timelines, show the person's path (what they chose + what's ahead), not every version.
  const chapters = useMemo(() => (plan ? pathChapters(plan) : []), [plan])
  const here = plan ? currentTimeline(plan) : null

  // The chapter that needs a decision now: the current one, else the next unchosen one.
  const activeId = useMemo(() => {
    if (!plan) return null
    if (focusId && plan.chapters.some((c) => c.id === focusId)) return focusId
    if (!isToday) return chapters.find((c) => !c.chosenOptionId)?.id ?? null
    const current = chapters.find((c) => c.start <= now && now < c.end && !c.chosenOptionId)
    if (current) return current.id
    return chapters.find((c) => c.start >= now && !c.chosenOptionId)?.id ?? null
  }, [plan, chapters, now, isToday, focusId])

  // A path was taken: show the saved plan, and say where it went on the calendar.
  const taken = (res: Pick<Taken, 'plan' | 'calendar'>, before: string | null | undefined) => {
    setPlan(res.plan)
    setExpanded(null)
    const moved = res.plan.currentTimelineId && res.plan.currentTimelineId !== before ? timelineById(res.plan, res.plan.currentTimelineId) : null
    const msg = CAL_MSG[res.calendar] ?? `Chosen. (Calendar: ${res.calendar})`
    setToast(moved ? `${msg} Your day now follows “${moved.name}”.` : msg)
    if (focusId) setParams({ date })
  }

  const commitChoice = async (c: Chapter, optionId: string): Promise<boolean> => {
    setBusy(optionId)
    try {
      taken(await api.choose(date, c.id, optionId), plan?.currentTimelineId)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const isPastDay = date < isoDate()
  // A chapter is missed if they said so, or (by default) if its time passed without a choice.
  const isMissed = (c: Chapter) =>
    !c.chosenOptionId && (Boolean(c.missed) || (settings?.assumeMissed !== false && (isPastDay || (isToday && c.end <= now))))
  const toggleChapter = (c: Chapter) => setExpanded(expanded === c.id ? null : c.id)

  // Every path gets a patience check-in. Starting one asks what it will cost or give
  // you; picking one after its time (or after missing it) asks what it did.
  const isOver = (c: Chapter) => isPastDay || (isToday && c.end <= now)
  const phaseOf = (c: Chapter) => (isMissed(c) || isOver(c) ? 'after' : 'before')
  const choose = (c: Chapter, optionId: string) => {
    const option = c.options.find((o) => o.id === optionId)
    if (option) setPending({ target: { kind: 'option', chapter: c, option }, phase: phaseOf(c) })
  }
  // "Something else": always there, whatever the plan offers.
  const somethingElse = (c: Chapter) => setPending({ target: { kind: 'other', chapter: c }, phase: phaseOf(c) })
  // Something came up: it runs from now (or when that chapter starts) until the chapter ends.
  const addCameUp = (slot: { during: Chapter; start: string }) =>
    setPending({ target: { kind: 'came_up', ...slot }, phase: isPastDay || (isToday && slot.during.end <= now) ? 'after' : 'before' })

  const taskEntry = (c: Chapter) => patience?.entries.find((e) => e.id === `task_${date}_${c.id}`)
  // Started (or finished) tasks you haven't said how they went yet.
  const canSettle = (c: Chapter) => {
    if (!c.chosenOptionId || !patience || (!isPastDay && !(isToday && c.start <= now))) return false
    const e = taskEntry(c)
    return e ? !e.settled : Boolean(c.chosenAt && c.chosenAt >= patience.startedAt)
  }
  const toSettle = chapters.filter((c) => canSettle(c) && isOver(c))
  const settle = (c: Chapter) => {
    const option = c.options.find((o) => o.id === c.chosenOptionId)
    if (option) setPending({ target: { kind: 'option', chapter: c, option }, phase: 'after' })
  }

  const checkIn = async (r: CheckInResult) => {
    if (!pending) return
    const { target, phase } = pending
    let at: { chapterId: string; optionId: string }
    let alreadyChosen = false
    if (target.kind === 'option') {
      at = { chapterId: target.chapter.id, optionId: target.option.id }
      alreadyChosen = target.chapter.chosenOptionId === target.option.id
      if (!alreadyChosen && !(await commitChoice(target.chapter, target.option.id))) return setPending(null)
    } else {
      // Something else / a new chapter: the path is made as it's taken. Errors show in the check-in.
      setBusy('other')
      try {
        const res =
          target.kind === 'other'
            ? await api.somethingElse(date, target.chapter.id, r.title)
            : await api.addChapter(date, { interruptsId: target.during.id, start: r.start, title: r.title })
        taken(res, plan?.currentTimelineId)
        at = { chapterId: res.chapterId, optionId: res.optionId }
      } finally {
        setBusy(null)
      }
    }
    setPatience(await api.patienceTask({ date, ...at, phase, amount: r.amount, minutes: r.minutes, withdrawal: r.withdrawal }))
    setPending(null)
    if (alreadyChosen) {
      const got = withWithdrawal(r.amount, r.withdrawal)
      setToast(`Checked in: ${got >= 0 ? 'gave you' : 'cost you'} ${Math.abs(got)} patience.`)
    }
  }

  // The + that shows above and below each chapter when you hover near it: something came up.
  const insertSlot = (prev?: Chapter, next?: Chapter) => {
    const slot = cameUp(prev, next, isToday ? now : null)
    if (!slot) return null
    const label = `Something came up during “${slot.during.title}” · until ${fmtTime(slot.during.end)}`
    return (
      <li className="tl-insert">
        <button className="tl-add" onClick={() => addCameUp(slot)} disabled={busy !== null} aria-label={label}>
          +
        </button>
        <span className="tl-add-hint">{label}</span>
      </li>
    )
  }
  const interrupted = (c: Chapter) => (c.interruptsId ? plan?.chapters.find((x) => x.id === c.interruptsId) : undefined)

  const setMissed = async (c: Chapter, missed: boolean) => {
    setBusy(c.id)
    try {
      setPlan(await api.setMissed(date, c.id, missed))
      setExpanded(null)
      setToast(missed ? 'Marked as missed - no worries.' : 'Back on your path.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const reset = async (c: Chapter) => {
    setBusy(c.id)
    try {
      setPlan(await api.resetChoice(date, c.id))
      refreshPatience() // its patience is refunded
      setExpanded(c.id)
      setToast('Path cleared, and its patience refunded. Pick a new one.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

  const chosenCount = chapters.filter((c) => c.chosenOptionId).length

  return (
    <div className="page today">
      <div className="page-head">
        <div>
          <div className="date-nav">
            <button className="icon-btn" onClick={() => setParams({ date: addDays(date, -1) })} aria-label="Previous day">
              ‹
            </button>
            <h1>{isToday ? 'Today' : prettyDate(date)}</h1>
            <button className="icon-btn" onClick={() => setParams({ date: addDays(date, 1) })} aria-label="Next day">
              ›
            </button>
            {!isToday && (
              <button className="btn ghost small" onClick={() => setParams({})}>
                Jump to today
              </button>
            )}
          </div>
          <p className="muted">
            {isToday ? prettyDate(date) : 'Preview'}
            {settings?.timezone ? ` · ${settings.timezone}` : ''}
          </p>
        </div>
        {plan && (
          <div className="progress">
            <span>
              {chosenCount}/{chapters.length} chapters chosen
            </span>
            <div className="bar">
              <div style={{ width: `${chapters.length ? (chosenCount / chapters.length) * 100 : 0}%` }} />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="banner error" onClick={() => setError(null)}>
          {error}
        </div>
      )}

      {isToday && <SleepCard />}

      {toSettle.length > 0 && (
        <div className="banner info settle-banner">
          <span>
            {toSettle.length === 1 ? `“${toSettle[0].title}” is done.` : `${toSettle.length} tasks are done.`} How much patience did{' '}
            {toSettle.length === 1 ? 'it' : 'they'} cost or give you?
          </span>
          <button className="btn small primary" onClick={() => settle(toSettle[0])}>
            Check in
          </button>
        </div>
      )}

      {plan === undefined && <p className="muted">Loading your story…</p>}

      {plan === null && (
        <div className="empty big">
          <div className="compass">🗺️</div>
          <h2>No adventure written for this day</h2>
          <p className="muted">Plan it ahead with a few routes, so you've always got a backup.</p>
          <Link className="btn primary" to={`/plan?date=${date}`}>
            Plan this day
          </Link>
        </div>
      )}

      {plan && (
        <>
          {plan.summary && <p className="summary lead">{plan.summary}</p>}
          {branching && here && (
            <div className="here-banner" style={{ '--c': here.color ?? 'var(--accent)' } as CSSProperties}>
              <div>
                <span className="muted small">You're on</span> <TimelineBadge timeline={here} />
              </div>
              <p>{here.description}</p>
              <p className="muted small">
                {calendarNote(here)}.{' '}
                {(plan.timelines?.length ?? 0) > 1 && 'Options marked → take you onto another version of the day.'}
              </p>
            </div>
          )}
          {showRevise && (
            <div id="revise-panel">
              <RevisePanel
                plan={plan}
                onPlan={(p) => {
                  setPlan(p)
                  setToast('Plan revised ✓')
                }}
              />
            </div>
          )}
          <div className="view-row">
            <ViewToggle
              view={view}
              onChange={setView}
              firstLabel={branching ? 'Your path' : 'Timeline'}
              secondLabel={branching ? 'All timelines' : 'Storylines'}
            />
            <span className="muted small">
              {view === 'storylines'
                ? branching
                  ? 'Every version of your day side by side. Storylines (the colours) weave between them.'
                  : 'Each column is one route through your day - follow one, or switch whenever you like.'
                : 'Your day, chapter by chapter.'}
            </span>
            <button className="btn ghost small view-row-end" onClick={() => toggleRevise()}>
              {showRevise ? 'Hide revise panel' : '✏️ Revise with AI'}
            </button>
          </div>
          {view === 'storylines' ? (
            branching ? (
              <TimelineMap plan={plan} busy={busy} onChoose={choose} onSomethingElse={somethingElse} />
            ) : (
              <StorylineLanes plan={plan} activeId={activeId} busy={busy} onChoose={choose} onSomethingElse={somethingElse} />
            )
          ) : (
            <>
          <StorylineLegend storylines={plan.storylines} />

          <ol className="timeline">
            {chapters.map((c, i) => {
              const chosen = c.options.find((o) => o.id === c.chosenOptionId)
              const otherTimeline = branching && c.timelineId !== here?.id ? timelineById(plan, c.timelineId) : null
              const isActive = c.id === activeId
              const isPast = isToday && c.end <= now
              const missed = isMissed(c)
              const isOpen = isActive || expanded === c.id
              return (
                <Fragment key={c.id}>
                {insertSlot(chapters[i - 1], c)}
                <li
                  className={`tl-item${c.interruptsId ? ' came-up' : ''}${isActive ? ' active' : ''}${isPast ? ' past' : ''}${chosen ? ' done' : ''}${missed && !isOpen ? ' missed' : ''}`}
                  style={chosen ? ({ '--c': optionColor(chosen, plan.storylines) } as CSSProperties) : undefined}
                >
                  <div className="tl-marker" />
                  <div className="tl-time">
                    {fmtTime(c.start)}
                    <span>{fmtTime(c.end)}</span>
                  </div>
                  <div className="tl-body">
                    <div className="tl-head" onClick={() => !isActive && toggleChapter(c)}>
                      <h3>
                        {c.title}
                        <SourceTag chapter={c} />
                        {interrupted(c) && <span className="tag came-up-tag">↳ came up during {interrupted(c)!.title}</span>}
                        {otherTimeline && <TimelineBadge timeline={otherTimeline} />}
                      </h3>
                      {isActive && !chosen && <span className="now-pill">{isToday && c.start <= now ? 'Now' : 'Up next'}</span>}
                    </div>

                    {chosen && !isOpen && (
                      <div className="chosen-line">
                        <KindBadge option={chosen} storylines={plan.storylines} />
                        <span className="chosen-title">{chosen.title}</span>
                        <SwitchTag option={chosen} timelines={plan.timelines} />
                        {canSettle(c) && (
                          <button className="btn small settle-btn" onClick={() => settle(c)}>
                            ⏳ How did it go?
                          </button>
                        )}
                        {(() => {
                          const e = taskEntry(c)
                          return e ? <span className={`ledger-amount ${e.kind}`}>{e.settled ? '' : '~'}{e.amount >= 0 ? '+' : ''}{e.amount}</span> : null
                        })()}
                        <button className="btn ghost small" onClick={() => reset(c)} disabled={busy === c.id}>
                          Change course
                        </button>
                      </div>
                    )}

                    {missed && !isOpen && (
                      <div className="chosen-line">
                        <span className="tag missed-tag">Missed</span>
                        <span className="chosen-title muted">That's okay - the day moved on.</span>
                        <button className="btn ghost small" onClick={() => setExpanded(c.id)} disabled={busy !== null}>
                          Actually, I did this
                        </button>
                        {c.missed && (
                          <button className="btn ghost small" onClick={() => setMissed(c, false)} disabled={busy !== null}>
                            Undo
                          </button>
                        )}
                      </div>
                    )}

                    {!chosen && !missed && !isOpen && (
                      <div className="preview-line">
                        {c.options.map((o) => (
                          <span key={o.id} className="preview-opt">
                            <KindBadge option={o} storylines={plan.storylines} />
                            <SwitchTag option={o} timelines={plan.timelines} />
                          </span>
                        ))}
                      </div>
                    )}

                    {isOpen && (
                      <>
                        {!chosen && (
                          <div className="prompt-row">
                            <p className="prompt">{missed ? 'Which way did it go?' : 'Which way does the story go?'}</p>
                            {!c.missed && (
                              <button className="btn ghost small" onClick={() => setMissed(c, true)} disabled={busy !== null}>
                                I missed this
                              </button>
                            )}
                          </div>
                        )}
                        <div className="paths">
                          {c.options.map((o) => (
                            <button
                              key={o.id}
                              className={`path${o.id === c.chosenOptionId ? ' picked' : ''}`}
                              style={{ '--c': optionColor(o, plan.storylines) } as CSSProperties}
                              onClick={() => choose(c, o.id)}
                              disabled={busy !== null}
                            >
                              <KindBadge option={o} storylines={plan.storylines} />
                              <span className="path-title">{o.title}</span>
                              {o.detail && <span className="path-detail">{o.detail}</span>}
                              <SwitchTag option={o} timelines={plan.timelines} />
                              <span className="path-foot">
                                {o.durationMinutes ? `${o.durationMinutes} min` : ''}
                                <span className="go">{busy === o.id ? 'Scheduling…' : o.id === c.chosenOptionId ? 'Chosen' : 'Choose →'}</span>
                              </span>
                            </button>
                          ))}
                          <button className="path something-else" onClick={() => somethingElse(c)} disabled={busy !== null}>
                            <span className="kind-badge">Something else</span>
                            <span className="path-title">Something else</span>
                            <span className="path-detail">Not on the plan? Do your own thing - say what, if you like.</span>
                            <span className="path-foot">
                              <span />
                              <span className="go">{busy === 'other' ? 'Scheduling…' : 'Choose →'}</span>
                            </span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </li>
                </Fragment>
              )
            })}
            {insertSlot(chapters.at(-1))}
          </ol>
            </>
          )}
          <div className="foot-actions">
            <button className="btn ghost small" onClick={() => toggleRevise()}>
              {showRevise ? 'Hide revise panel' : '✏️ Revise with AI'}
            </button>
            <Link className="btn ghost small" to={`/plan?date=${date}`}>
              Edit this day's plan
            </Link>
          </div>
        </>
      )}

      {pending && (() => {
        const { target, phase } = pending
        // The after check-in starts from what you said before (and how much withdrawal you were in).
        const entry = target.kind === 'option' ? taskEntry(target.chapter) : undefined
        const same = target.kind === 'option' && entry?.optionId === target.option.id
        return (
          <PatienceCheckIn
            key={`${target.kind}-${target.kind === 'came_up' ? target.during.id : target.chapter.id}-${phase}`}
            phase={phase}
            date={date}
            target={target}
            expected={same ? entry?.expected : null}
            withdrawal={same ? entry?.withdrawal : null}
            onCancel={() => setPending(null)}
            onConfirm={checkIn}
          />
        )
      })()}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
