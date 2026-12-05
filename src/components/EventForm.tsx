import { Loader2 } from "lucide-react"
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ApiError } from "@/lib/api"
import { toDateTimeLocal } from "@/lib/format"
import {
  EVENT_CATEGORIES,
  type Event,
  type EventCategory,
  type EventInput,
  type EventStatus,
  type FieldErrors,
} from "@/lib/types"

interface EventFormProps {
  initial?: Event | null
  submitLabel: string
  onSubmit: (input: EventInput) => Promise<void>
  onCancel: () => void
  onDirtyChange?: (dirty: boolean) => void
}

interface FormValues {
  title: string
  description: string
  date: string
  location: string
  category: EventCategory
  capacity: string
  status: EventStatus
  isPrivate: boolean
}

const emptyValues: FormValues = {
  title: "",
  description: "",
  date: "",
  location: "",
  category: "Community",
  capacity: "20",
  status: "published",
  isPrivate: false,
}

function initialValues(event?: Event | null): FormValues {
  if (!event) return emptyValues
  return {
    title: event.title,
    description: event.description,
    date: toDateTimeLocal(event.date),
    location: event.location,
    category: event.category as EventCategory,
    capacity: String(event.capacity),
    status: event.status,
    isPrivate: event.isPrivate,
  }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="text-xs text-destructive">
      {message}
    </p>
  )
}

export function EventForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  onDirtyChange,
}: EventFormProps) {
  const baseline = useMemo(() => initialValues(initial), [initial])
  const [values, setValues] = useState<FormValues>(baseline)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const isDirty =
    values.title !== baseline.title ||
    values.description !== baseline.description ||
    values.date !== baseline.date ||
    values.location !== baseline.location ||
    values.category !== baseline.category ||
    values.capacity !== baseline.capacity ||
    values.status !== baseline.status ||
    values.isPrivate !== baseline.isPrivate

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  function update(field: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  function bind(field: keyof FormValues) {
    return (
      changeEvent: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => update(field, changeEvent.target.value)
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setMessage("")
    setErrors({})

    const clientErrors: FieldErrors = {}
    if (values.title.trim().length < 3) {
      clientErrors.title = "Title must be at least 3 characters."
    }
    if (values.description.trim().length < 10) {
      clientErrors.description = "Description must be at least 10 characters."
    }
    if (!values.date || Number.isNaN(Date.parse(values.date))) {
      clientErrors.date = "Choose a valid date and time."
    }
    if (values.location.trim().length < 2) {
      clientErrors.location = "Enter a location."
    }
    const capacity = Number(values.capacity)
    if (!Number.isInteger(capacity) || capacity < 1) {
      clientErrors.capacity = "Capacity must be a whole number of at least 1."
    }

    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors)
      return
    }

    setSubmitting(true)
    try {
      await onSubmit({
        title: values.title.trim(),
        description: values.description.trim(),
        date: new Date(values.date).toISOString(),
        location: values.location.trim(),
        category: values.category,
        capacity,
        status: values.status,
        isPrivate: values.isPrivate,
      })
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setErrors(cause.fields)
      } else {
        setMessage("Something went wrong. Please try again.")
      }
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          placeholder="Design Systems Meetup"
          value={values.title}
          onChange={bind("title")}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? "title-error" : undefined}
        />
        <FieldError id="title-error" message={errors.title} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          placeholder="What is this event about? Who is it for?"
          value={values.description}
          onChange={bind("description")}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? "description-error" : undefined}
        />
        <FieldError id="description-error" message={errors.description} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="date">Date and time</Label>
          <Input
            id="date"
            type="datetime-local"
            value={values.date}
            onChange={bind("date")}
            aria-invalid={Boolean(errors.date)}
            aria-describedby={errors.date ? "date-error" : undefined}
          />
          <FieldError id="date-error" message={errors.date} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="capacity">Capacity</Label>
          <Input
            id="capacity"
            type="number"
            min={1}
            max={10000}
            inputMode="numeric"
            value={values.capacity}
            onChange={bind("capacity")}
            aria-invalid={Boolean(errors.capacity)}
            aria-describedby={errors.capacity ? "capacity-error" : undefined}
          />
          <FieldError id="capacity-error" message={errors.capacity} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div className="space-y-1.5">
          <Label htmlFor="location">Location</Label>
          <Input
            id="location"
            placeholder="The Foundry, 12 Bridge Street"
            value={values.location}
            onChange={bind("location")}
            aria-invalid={Boolean(errors.location)}
            aria-describedby={errors.location ? "location-error" : undefined}
          />
          <FieldError id="location-error" message={errors.location} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <select
            id="category"
            value={values.category}
            onChange={bind("category")}
            aria-invalid={Boolean(errors.category)}
            aria-describedby={errors.category ? "category-error" : undefined}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:border-ring"
          >
            {EVENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
          <FieldError id="category-error" message={errors.category} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="status">Status</Label>
        <select
          id="status"
          value={values.status}
          onChange={bind("status")}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:border-ring"
        >
          <option value="published">Published — open for registration</option>
          <option value="draft">Draft — hidden from guests and registration</option>
        </select>
        <FieldError id="status-error" message={errors.status} />
      </div>

      <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
        <input
          id="isPrivate"
          type="checkbox"
          checked={values.isPrivate}
          onChange={(e) =>
            setValues((current) => ({ ...current, isPrivate: e.target.checked }))
          }
          className="mt-0.5 h-4 w-4 rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="space-y-0.5">
          <Label htmlFor="isPrivate" className="cursor-pointer">
            Private event (invite-only)
          </Label>
          <p className="text-xs text-muted-foreground">
            Hidden from public listings and search. Only guests on your email list
            can register via the event&apos;s private invite link.
          </p>
        </div>
      </div>

      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  )
}
