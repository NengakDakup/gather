import type { Event } from "@shared/types"

/**
 * Events store an absolute instant (ISO 8601 with a timezone, normally UTC).
 * Calendar files and Google Calendar links use UTC too, so the calendar app
 * converts the instant into whatever local timezone the viewer is in.
 */
export const DEFAULT_EVENT_DURATION_MS = 2 * 60 * 60 * 1000

type CalendarEvent = Pick<
  Event,
  "id" | "title" | "description" | "date" | "location"
>

const encoder = new TextEncoder()

function eventStart(event: CalendarEvent): Date {
  const start = new Date(event.date)
  if (Number.isNaN(start.getTime())) {
    throw new Error(`Event ${event.id} has an invalid date.`)
  }
  return start
}

function eventEnd(event: CalendarEvent): Date {
  return new Date(eventStart(event).getTime() + DEFAULT_EVENT_DURATION_MS)
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/** Format an instant as the UTC basic format used by iCalendar and Google. */
export function toCalendarUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

/** Escape a value for an iCalendar TEXT property (RFC 5545, section 3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n")
}

/**
 * Fold a content line at 75 octets, including the leading space on
 * continuation lines. Iterating code points keeps UTF-8 characters intact.
 */
export function foldIcsLine(line: string, maxBytes = 75): string {
  const physicalLines: string[] = []
  let current = ""
  let currentBytes = 0
  let continuation = false

  for (const character of line) {
    const characterBytes = encoder.encode(character).length
    const limit = continuation ? maxBytes - 1 : maxBytes
    if (currentBytes + characterBytes > limit && current.length > 0) {
      physicalLines.push((continuation ? " " : "") + current)
      current = ""
      currentBytes = 0
      continuation = true
    }
    current += character
    currentBytes += characterBytes
  }

  physicalLines.push((continuation ? " " : "") + current)
  return physicalLines.join("\r\n")
}

/**
 * A stable UID means importing the same event twice updates the existing
 * calendar entry instead of creating a duplicate.
 */
function icsUid(event: CalendarEvent): string {
  return `gather-event-${event.id}@gather.app`
}

export function buildEventIcs(
  event: CalendarEvent,
  options: { url?: string; now?: Date } = {},
): string {
  const start = eventStart(event)
  const end = eventEnd(event)
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Gather//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsUid(event)}`,
    `DTSTAMP:${toCalendarUtc(options.now ?? new Date())}`,
    `DTSTART:${toCalendarUtc(start)}`,
    `DTEND:${toCalendarUtc(end)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.description)}`,
    `LOCATION:${escapeIcsText(event.location)}`,
  ]

  if (options.url) lines.push(`URL:${options.url}`)

  lines.push("STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR")

  return lines.map((line) => foldIcsLine(line)).join("\r\n") + "\r\n"
}

export function googleCalendarUrl(
  event: CalendarEvent,
  options: { url?: string } = {},
): string {
  const start = eventStart(event)
  const end = eventEnd(event)
  const details = options.url
    ? `${event.description}\n\n${options.url}`
    : event.description
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${toCalendarUtc(start)}/${toCalendarUtc(end)}`,
    details,
    location: event.location,
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export function icsFilename(event: CalendarEvent): string {
  const slug = event.title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "")

  return `gather-${slug ? `${slug}-` : ""}${event.id}.ics`
}

/** Trigger a browser download of the event as an .ics file. */
export function downloadEventIcs(
  event: CalendarEvent,
  options: { url?: string } = {},
): void {
  const blob = new Blob([buildEventIcs(event, options)], {
    type: "text/calendar;charset=utf-8",
  })
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = objectUrl
  anchor.download = icsFilename(event)
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
}
