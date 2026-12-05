import { describe, expect, it } from "vitest"

import {
  eventSchema,
  eventStatusSchema,
  parseBody,
  participantSchema,
  registrationSchema,
} from "./validation"

const validEvent = {
  title: "Design Systems Meetup",
  description: "An evening of short talks about tokens and components.",
  date: "2030-05-04T18:00:00.000Z",
  location: "The Foundry",
  category: "Design",
  capacity: "40",
}

describe("eventSchema", () => {
  it("accepts a valid event and coerces capacity", () => {
    const result = eventSchema.safeParse(validEvent)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.capacity).toBe(40)
  })

  it("rejects an unknown category", () => {
    expect(
      eventSchema.safeParse({ ...validEvent, category: "Space travel" }).success,
    ).toBe(false)
  })

  it("rejects a non-numeric capacity", () => {
    expect(eventSchema.safeParse({ ...validEvent, capacity: "many" }).success).toBe(
      false,
    )
  })

  it("defaults status to published and accepts draft", () => {
    const def = eventSchema.safeParse(validEvent)
    expect(def.success).toBe(true)
    if (def.success) expect(def.data.status).toBe("published")

    const draft = eventSchema.safeParse({ ...validEvent, status: "draft" })
    expect(draft.success).toBe(true)
    if (draft.success) expect(draft.data.status).toBe("draft")

    expect(
      eventSchema.safeParse({ ...validEvent, status: "archived" }).success,
    ).toBe(false)
  })
})

describe("eventStatusSchema", () => {
  it("accepts draft and published only", () => {
    expect(eventStatusSchema.safeParse({ status: "draft" }).success).toBe(true)
    expect(eventStatusSchema.safeParse({ status: "published" }).success).toBe(true)
    expect(eventStatusSchema.safeParse({ status: "hidden" }).success).toBe(false)
  })
})

describe("registrationSchema", () => {
  it("trims and lowercases email addresses", () => {
    const result = registrationSchema.safeParse({
      name: "  Maya Chen ",
      email: "  MAYA@Example.COM ",
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data).toEqual({ name: "Maya Chen", email: "maya@example.com" })
    }
  })

  it("accepts an optional trimmed referral token", () => {
    const result = registrationSchema.safeParse({
      name: "Maya Chen",
      email: "maya@example.com",
      ref: "  abc123.def456  ",
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.ref).toBe("abc123.def456")
    }
  })
})

describe("participantSchema", () => {
  it("accepts every declared team", () => {
    for (const team of ["devs", "security", "automation", "creatives"]) {
      expect(participantSchema.safeParse({ name: "Ada", team }).success).toBe(true)
    }
  })

  it("rejects an unknown team", () => {
    expect(
      participantSchema.safeParse({ name: "Ada", team: "marketing" }).success,
    ).toBe(false)
  })
})

describe("parseBody", () => {
  it("returns a field error for the first issue on each field", () => {
    const result = parseBody(registrationSchema, { name: "A", email: "nope" })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.fields.name).toBeTruthy()
      expect(result.fields.email).toBeTruthy()
    }
  })
})
