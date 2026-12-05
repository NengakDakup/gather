import { describe, expect, it } from "vitest"

import {
  buildEventIcs,
  DEFAULT_EVENT_DURATION_MS,
  escapeIcsText,
  foldIcsLine,
  googleCalendarUrl,
  icsFilename,
  toCalendarUtc,
} from "./calendar"

const event = {
  id: 7,
  title: "Design, systems; meetup",
  description: "Tokens & components\nBring a laptop.",
  date: "2030-05-04T20:00:00+02:00",
  location: "The Foundry, Yaba",
}

describe("toCalendarUtc", () => {
  it("converts an offset date to the same UTC instant", () => {
    expect(toCalendarUtc(new Date("2030-05-04T20:00:00+02:00"))).toBe(
      "20300504T180000Z",
    )
  })

  it("keeps UTC dates unchanged", () => {
    expect(toCalendarUtc(new Date("2030-05-04T18:30:45.000Z"))).toBe(
      "20300504T183045Z",
    )
  })
})

describe("escapeIcsText", () => {
  it("escapes backslashes, separators, and line breaks", () => {
    expect(
      escapeIcsText("Talk, Q&A; path\\to\nnext\r\nline"),
    ).toBe("Talk\\, Q&A\\; path\\\\to\\nnext\\nline")
  })
})

describe("foldIcsLine", () => {
  it("folds at 75 octets without splitting multibyte characters", () => {
    const line = `SUMMARY:${"a".repeat(70)}${"é".repeat(20)}🚀${"b".repeat(20)}`
    const folded = foldIcsLine(line)
    const physicalLines = folded.split("\r\n")
    const encoder = new TextEncoder()

    expect(physicalLines.length).toBeGreaterThan(1)
    for (const [index, physical] of physicalLines.entries()) {
      expect(encoder.encode(physical).length).toBeLessThanOrEqual(75)
      if (index > 0) expect(physical.startsWith(" ")).toBe(true)
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line)
  })
})

describe("buildEventIcs", () => {
  const ics = buildEventIcs(event, {
    url: "https://gather.test/events/7",
    now: new Date("2026-01-02T03:04:05.000Z"),
  })

  it("uses UTC start and end times", () => {
    expect(ics).toContain("DTSTART:20300504T180000Z")
    expect(ics).toContain(
      `DTEND:${toCalendarUtc(
        new Date(new Date(event.date).getTime() + DEFAULT_EVENT_DURATION_MS),
      )}`,
    )
  })

  it("escapes event text", () => {
    expect(ics).toContain("SUMMARY:Design\\, systems\\; meetup")
    expect(ics).toContain(
      "DESCRIPTION:Tokens & components\\nBring a laptop.",
    )
    expect(ics).toContain("LOCATION:The Foundry\\, Yaba")
  })

  it("emits a complete, CRLF-delimited calendar with a stable UID", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true)
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true)
    expect(ics).toContain("DTSTAMP:20260102T030405Z")
    expect(ics).toContain("UID:gather-event-7@gather.app")
    expect(ics).toContain("URL:https://gather.test/events/7")
    expect(ics).not.toMatch(/(?<!\r)\n/)
    expect(buildEventIcs(event)).toContain("UID:gather-event-7@gather.app")
  })
})

describe("googleCalendarUrl", () => {
  it("encodes the event and uses the same UTC instant", () => {
    const url = new URL(
      googleCalendarUrl(event, { url: "https://gather.test/events/7" }),
    )

    expect(url.origin + url.pathname).toBe(
      "https://calendar.google.com/calendar/render",
    )
    expect(url.searchParams.get("action")).toBe("TEMPLATE")
    expect(url.searchParams.get("text")).toBe(event.title)
    expect(url.searchParams.get("dates")).toBe(
      "20300504T180000Z/20300504T200000Z",
    )
    expect(url.searchParams.get("details")).toBe(
      `${event.description}\n\nhttps://gather.test/events/7`,
    )
    expect(url.searchParams.get("location")).toBe(event.location)
  })
})

describe("icsFilename", () => {
  it("builds a readable filename and falls back to the event id", () => {
    expect(icsFilename(event)).toBe("gather-design-systems-meetup-7.ics")
    expect(icsFilename({ ...event, title: "東京" })).toBe("gather-7.ics")
  })
})
