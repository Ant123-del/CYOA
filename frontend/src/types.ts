export type GoalStatus = 'backlog' | 'todo' | 'doing' | 'done'
export type Priority = 'high' | 'medium' | 'low'
/** other = "Something else": the person's own path, added when they take it. */
export type OptionKind = 'yes' | 'yes_and' | 'no' | 'no_and' | 'route' | 'other'
export type ChapterSource = 'calendar' | 'goal' | 'custom' | 'meal' | 'break'

export interface Goal {
  id: string
  title: string
  description: string
  status: GoalStatus
  priority: Priority
  estimateMinutes: number | null
  dueDate: string | null
  tags: string[]
  order: number
  createdAt?: string | null
  updatedAt?: string | null
}

export type GoalInput = Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>

export interface Option {
  id: string
  kind: OptionKind
  storylineId: string | null
  title: string
  detail: string
  durationMinutes: number | null
  goalIds: string[]
  nextTimelineId?: string | null // where the day goes after this choice (null = stay)
}

export interface Chapter {
  id: string
  start: string
  end: string
  title: string
  priority: Priority
  source: ChapterSource
  calendarEventId: string | null
  calendarId?: string | null
  calendarName?: string | null
  calendarColor?: string | null
  scheduledCalendarId?: string | null
  timelineId?: string | null
  activityId?: string | null
  interruptsId?: string | null // "Something came up": the chapter it interrupted (it ends with it)
  missed?: boolean
  options: Option[]
  chosenOptionId: string | null
  chosenAt: string | null
  scheduledEventId: string | null
}

export interface Storyline {
  id: string
  name: string
  description: string
  color: string | null
}

export interface Timeline {
  id: string
  name: string
  description: string
  color: string | null
  role?: 'healthy' | 'recovery' | 'rebel' | null
  keptEventIds: string[]
  skippedEvents: string[]
}

export interface Revision {
  at: string
  feedback: string
  timelineId: string | null
  reply: string
  applied: number
}

export interface DayPlan {
  date: string
  priorities: string
  dayStart: string
  dayEnd: string
  summary: string
  storylines: Storyline[]
  timelines?: Timeline[]
  currentTimelineId?: string | null
  chapters: Chapter[]
  revisions?: Revision[]
  updatedAt?: string | null
}

export interface DaySummary {
  date: string
  chapters: number
  chosen: number
  storylines: number
}

export interface UserSettings {
  email: string
  displayName: string
  timezone: string
  reminderLeadMinutes: number
  emailReminders: boolean
  notifyEmail: string
  calendarId: string
  calendarName: string
  googleConnected: boolean
  hasWritableCalendar?: boolean
  breakfastEnabled: boolean
  breakfastTime: string
  lunchEnabled: boolean
  lunchTime: string
  dinnerEnabled: boolean
  dinnerTime: string
  mealNotes: string
  assumeMissed: boolean
  sleepTargetHours: number
  patienceInterestPerHour: number // % an hour, compounding, while the balance is negative
  patienceTags: Record<string, TagPatience> // default patience per board tag
}

export type SleepStatus = 'unknown' | 'rested' | 'low' | 'deprived'

export interface SleepSession {
  id: string
  start: string
  end: string | null
  source: 'live' | 'manual'
}

export interface SleepSummary {
  asleep: boolean
  sleepingSince: string | null
  sessionId: string | null
  targetHours: number
  status: SleepStatus
  lastSleepHours: number | null
  lastWokeAt: string | null
  hoursAwake: number | null
  sleptLast24h: number
  avgHours7d: number | null
  debtHours: number
  nightsTracked: number
  typicalBedtime: string | null
  typicalWake: string | null
  wakeAnchor: string
  suggestedBedtime: string
  windDownAt: string
  sessions: SleepSession[]
}

export interface CalendarEvent {
  id: string
  summary: string
  description: string
  start: string
  end: string
  allDay: boolean
  createdByCyoa: boolean
}

export interface LinkedCalendar {
  key: string
  calendarId: string
  calendarName: string
  color: string | null
  isDefault: boolean
  readEnabled: boolean
  canWrite: boolean // shared with "Make changes to events"
  readOnly: boolean // user chose "never edit"
  writable: boolean // canWrite && !readOnly
}

export interface CalendarInfo {
  serviceAccountEmail: string
  calendars: LinkedCalendar[]
  maxCalendars: number
  hasWritable: boolean
  pending: { calendarId: string; code: string } | null
}

export interface CalendarLinkResult {
  status: 'linked' | 'verify'
  calendarId: string
  calendarName: string
  code?: string
  message?: string
}

export const KIND_LABEL: Record<OptionKind, string> = {
  yes: 'Yes',
  yes_and: 'Yes, and…',
  no: 'No',
  no_and: 'No, and…',
  route: 'Route',
  other: 'Something else',
}

export interface MemoryNote {
  id: string
  text: string
  source: 'user' | 'ai'
  createdAt: string | null
}

export interface AIMemory {
  notes: MemoryNote[]
  log: { at: string; type: string; date: string | null; text: string }[]
}

export interface PlanJob {
  jobId: string
  date: string
  status: 'queued' | 'running' | 'done' | 'error'
  error: string | null
  notifyEmail: boolean
  createdAt: string | null
}

// ---------- Hope: manifestations ----------

/** "goal" is an ultimate goal in life (older "positive" manifestations are read as goals). */
export type ManifestationKind = 'complicated' | 'goal'

export interface Manifestation {
  id: string
  kind: ManifestationKind
  title: string
  description: string // goal only
  evidence: string[] // goal only: progress already made, or what makes you grateful for where you are
  problem: string // complicated only: the stressor, as unbiased as possible
  naturalManifestations: string[] // complicated only: the thoughts that come with it
  corrected: string // complicated only: the words to repeat to yourself
  goalId: string // complicated only: the ultimate goal it leads toward
  createdAt?: string | null
  updatedAt?: string | null
}

export type ManifestationInput = Pick<
  Manifestation,
  'kind' | 'title' | 'description' | 'evidence' | 'problem' | 'naturalManifestations' | 'corrected' | 'goalId'
>

// ---------- Patience: the currency of hope ----------

/** emission = gaining patience, absorption = losing it */
export type PatienceKind = 'emission' | 'absorption'
export type PatienceSource = 'start' | 'open' | 'revise' | 'sleep' | 'task' | 'log' | 'interest'

/**
 * A tag's default patience. fixed: always `points`. parabola: a want or need that climbs
 * to `points` at `idealMinutes`, falls back to 0 after another `widthMinutes`, and keeps
 * falling past that (accustomed to the luxury).
 */
export interface TagPatience {
  mode: 'fixed' | 'parabola'
  points: number
  idealMinutes: number
  widthMinutes: number
}

export interface PatienceEntry {
  id: string
  at: string
  date: string
  amount: number
  kind: PatienceKind
  source: PatienceSource
  label: string
  tags: string[]
  activityKey: string | null
  chapterId: string | null
  optionId: string | null
  minutes: number | null
  expected: number | null // tasks: what you said before (not bent by withdrawals)
  actual: number | null // tasks: what you said after
  estimate?: number | null // what you said this one was; `amount` is it after withdrawals
  withdrawal?: number | null // -1..1: which side of the peak you were on, and how far
  settled: boolean
  count: number | null
}

export interface PatienceSummary {
  balance: number
  startedAt: string
  interestPerHour: number
  emittedToday: number
  absorbedToday: number
  unsettled: number
  entries: PatienceEntry[]
}

export interface PatienceSuggestion {
  amount: number
  basis: 'history' | 'tag' | 'need' | 'average' | 'fallback'
  samples: number
  profile: TagPatience | null
  minutes: number | null
  label: string
  tags: string[]
}
