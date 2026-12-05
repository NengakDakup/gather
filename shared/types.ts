/**
 * Shapes shared by the Worker and the React app.
 * Declared once so the client and server cannot drift apart.
 */

export const TEAM_IDS = ["devs", "security", "automation", "creatives"] as const

export type TeamId = (typeof TEAM_IDS)[number]

export const EVENT_CATEGORIES = [
  "Technology",
  "Design",
  "Workshop",
  "Community",
  "Startup",
  "Career",
  "Social",
] as const

export type EventCategory = (typeof EVENT_CATEGORIES)[number]

export const ROLES = ["attendee", "organizer"] as const

export type Role = (typeof ROLES)[number]

export const EVENT_STATUSES = ["draft", "published"] as const

export type EventStatus = (typeof EVENT_STATUSES)[number]

export const EVENT_SORTS = ["date", "title", "seats", "created"] as const

export type EventSort = (typeof EVENT_SORTS)[number]

export type SortOrder = "asc" | "desc"

export interface Event {
  id: number
  organizer_id: number
  title: string
  description: string
  date: string
  location: string
  category: string
  capacity: number
  status: EventStatus
  isPrivate: boolean
  inviteCode?: string | null
  created_at: string
  organizer_name: string
  organizer_email: string
  registered: number
  seatsRemaining: number
  isPast: boolean
}

export interface WaitlistStatus {
  status: "waiting" | "confirmed"
  position: number | null
}

export interface Attendee {
  id: number
  event_id: number
  name: string
  email: string
  created_at: string
  referred_by_registration_id?: number | null
  referralCount?: number
}

export interface Inviter {
  name: string
}

export interface RegistrationTimelinePoint {
  date: string
  count: number
  cumulative: number
}

export interface OrganizerEventComparisonItem {
  id: number
  title: string
  date: string
  category: string
  capacity: number
  registered: number
  seatsRemaining: number
  fillRate: number
  isPast: boolean
  isCurrent: boolean
}

export interface EventAnalytics {
  event: Event
  summary: {
    registered: number
    capacity: number
    seatsRemaining: number
    fillRate: number
  }
  registrationsOverTime: RegistrationTimelinePoint[]
  comparison: {
    totalEvents: number
    otherEventCount: number
    averageFillRate: number | null
    averageRegistered: number | null
    fillRateDelta: number | null
    rankByFillRate: number
    events: OrganizerEventComparisonItem[]
  }
}

/** Any signed-in account. Kept under the original name; role says what it can do. */
export interface Organizer {
  id: number
  name: string
  email: string
  role: Role
}

export interface MyRegistration {
  id: number
  event_id: number
  event_title: string
  event_date: string
  event_location: string
  created_at: string
}

/**
 * The non-personal details shown on the cancellation page before an attendee
 * confirms. Deliberately no names, emails, or other attendees' data.
 */
export interface CancellationLookup {
  eventId: number
  eventTitle: string
  eventDate: string
  eventLocation: string
}

export interface LabMessage {
  id: number
  to_address: string
  subject: string
  body: string
  created_at: string
}

export interface PrivateInviteEvent {
  id: number
  title: string
  description: string
  date: string
  location: string
  category: string
  capacity: number
  organizer_name: string
  organizer_email: string
  registered: number
  seatsRemaining: number
  isPast: boolean
}

export interface GuestListEntry {
  id: number
  event_id: number
  email: string
  created_at: string
  admitted: boolean
  admittedAt: string | null
  attendeeName: string | null
}

export interface GuestListSummary {
  invited: number
  admitted: number
  remaining: number
}

export interface EventInput {
  title: string
  description: string
  date: string
  location: string
  category: string
  capacity: number
  status?: EventStatus
  isPrivate?: boolean
}

export interface SignupInput {
  name: string
  email: string
  password: string
}

export interface Participant {
  id: number
  name: string
  team: TeamId
  created_at: string
}

export interface TeamCounts {
  total: number
  teams: Record<TeamId, number>
}

export interface FieldErrors {
  [field: string]: string
}

export interface BriefLink {
  label: string
  href: string
}

export interface BriefFaq {
  question: string
  answer: string
  links?: BriefLink[]
}

export interface HackathonBrief {
  id: TeamId
  name: string
  tagline: string
  mission: string
  color: string
  tint: string
  tools: BriefLink[]
  faqs: BriefFaq[]
  deliverables: Array<{
    title: string
    detail: string
    acceptance: string
    links?: BriefLink[]
  }>
  rules: string[]
  judged: string[]
}
