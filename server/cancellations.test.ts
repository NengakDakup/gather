import { describe, expect, it } from "vitest"

import {
  createCancelToken,
  hashCancelToken,
  isValidCancelToken,
} from "./cancellations"

describe("cancel tokens", () => {
  it("creates 48 lowercase hex characters", () => {
    for (let index = 0; index < 50; index += 1) {
      const token = createCancelToken()
      expect(token).toMatch(/^[0-9a-f]{48}$/)
      expect(isValidCancelToken(token)).toBe(true)
    }
  })

  it("creates a fresh token on every call", () => {
    const tokens = new Set(Array.from({ length: 20 }, createCancelToken))
    expect(tokens.size).toBe(20)
  })

  it("rejects malformed tokens so junk never reaches the database", () => {
    expect(isValidCancelToken("")).toBe(false)
    expect(isValidCancelToken("ABC")).toBe(false)
    expect(isValidCancelToken("g".repeat(48))).toBe(false)
    expect(isValidCancelToken("a".repeat(47))).toBe(false)
    expect(isValidCancelToken("a".repeat(49))).toBe(false)
    expect(isValidCancelToken(undefined)).toBe(false)
    expect(isValidCancelToken(123)).toBe(false)
  })

  it("hashes deterministically to a SHA-256 digest, not the raw token", async () => {
    const token = createCancelToken()
    const hash = await hashCancelToken(token)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).toBe(await hashCancelToken(token))
    expect(hash).not.toBe(token)
  })
})
