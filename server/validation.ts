import { z } from "zod"

import { EVENT_CATEGORIES, EVENT_STATUSES, ROLES, TEAM_IDS } from "@shared/types"

const emailField = z
  .string({ error: "Enter your email." })
  .trim()
  .toLowerCase()
  .max(200, "Email must be 200 characters or fewer.")
  .email("Enter a valid email address.")

export const eventSchema = z.object({
  title: z
    .string({ error: "Enter a title." })
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(120, "Title must be 120 characters or fewer."),
  description: z
    .string({ error: "Enter a description." })
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(2000, "Description must be 2000 characters or fewer."),
  date: z
    .string({ error: "Choose a date and time." })
    .trim()
    .refine(
      (value) => Number.isFinite(Date.parse(value)),
      "Enter a valid date and time.",
    ),
  location: z
    .string({ error: "Enter a location." })
    .trim()
    .min(2, "Location must be at least 2 characters.")
    .max(160, "Location must be 160 characters or fewer."),
  category: z.enum(EVENT_CATEGORIES, { error: "Choose a category." }),
  capacity: z.coerce
    .number({ error: "Enter a capacity." })
    .int("Capacity must be a whole number.")
    .min(1, "Capacity must be at least 1.")
    .max(10000, "Capacity must be 10,000 or fewer."),
  status: z
    .enum(EVENT_STATUSES, { error: "Choose draft or published." })
    .default("published"),
  isPrivate: z.boolean().optional().default(false),
})

export const eventStatusSchema = z.object({
  status: z.enum(EVENT_STATUSES, { error: "Choose draft or published." }),
})

export const guestCheckSchema = z.object({
  email: emailField,
})

export const guestListAddSchema = z.object({
  emails: z
    .array(emailField)
    .min(1, "Enter at least one valid email address.")
    .max(500, "Add up to 500 emails at a time."),
})

export const registrationSchema = z.object({
  name: z
    .string({ error: "Enter your name." })
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(80, "Name must be 80 characters or fewer."),
  email: emailField,
  ref: z
    .string()
    .trim()
    .max(512)
    .optional()
    .transform((value) => (value ? value : undefined)),
})

export const signupSchema = z.object({
  name: z
    .string({ error: "Enter your name." })
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(80, "Name must be 80 characters or fewer."),
  email: emailField,
  password: z
    .string({ error: "Choose a password." })
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password must be 200 characters or fewer."),
})

/**
 * Signup plus an account role. The organizer-invite script posts through the
 * same endpoint, so the role is part of the payload; the web form leaves it
 * out and gets the default.
 */
export const accountSignupSchema = signupSchema.extend({
  role: z.enum(ROLES, { error: "Choose a valid role." }).default("attendee"),
})

const nameField = z
  .string({ error: "Enter your name." })
  .trim()
  .min(2, "Name must be at least 2 characters.")
  .max(80, "Name must be 80 characters or fewer.")

export const profileSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  name: nameField,
  email: emailField,
})

export const forgotPasswordSchema = z.object({
  email: emailField,
})

export const resetPasswordSchema = z.object({
  email: emailField,
  code: z
    .string({ error: "Enter the code from your email." })
    .trim()
    .regex(/^\d{4,8}$/, "Enter the code from your email."),
  password: z
    .string({ error: "Choose a new password." })
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password must be 200 characters or fewer."),
})

export const loginSchema = z.object({
  email: emailField,
  password: z
    .string({ error: "Enter your password." })
    .min(1, "Enter your password."),
})

export const participantSchema = z.object({
  name: z
    .string({ error: "Enter your name." })
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(60, "Name must be 60 characters or fewer."),
  team: z.enum(TEAM_IDS, { error: "Choose your team." }),
})

export type EventInput = z.infer<typeof eventSchema>
export type RegistrationInput = z.infer<typeof registrationSchema>
export type ParticipantInput = z.infer<typeof participantSchema>

export type FieldErrors = Record<string, string>

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; fields: FieldErrors }

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): ParseResult<T> {
  const result = schema.safeParse(body)
  if (result.success) return { ok: true, data: result.data }

  const fields: FieldErrors = {}
  for (const issue of result.error.issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in fields)) {
      fields[key] = issue.message
    }
  }

  return { ok: false, message: "Please check the highlighted fields.", fields }
}
