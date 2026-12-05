import { Check, Copy, Loader2, MailX, TicketX } from "lucide-react"
import { useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError } from "@/lib/api"
import type { Event, FieldErrors } from "@/lib/types"

interface RegisterFormProps {
  event: Event
  onRegistered: (seatsRemaining: number, alreadyRegistered: boolean) => void
  onRefresh: () => void
}

interface Confirmation {
  name: string
  email: string
  alreadyRegistered: boolean
  cancelToken: string
}

export function RegisterForm({
  event,
  onRegistered,
  onRefresh,
}: RegisterFormProps) {
  const [values, setValues] = useState({ name: "", email: "" })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [confirmed, setConfirmed] = useState<Confirmation | null>(null)
  const [copied, setCopied] = useState(false)

  function update(field: "name" | "email", value: string) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(reactEvent: React.FormEvent<HTMLFormElement>) {
    reactEvent.preventDefault()
    setMessage("")
    setErrors({})

    const clientErrors: FieldErrors = {}
    if (values.name.trim().length < 2) {
      clientErrors.name = "Enter your name."
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      clientErrors.email = "Enter a valid email address."
    }
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors)
      return
    }

    setSubmitting(true)
    try {
      const result = await api.register(event.id, {
        name: values.name.trim(),
        email: values.email.trim(),
      })
      onRegistered(result.seatsRemaining, result.alreadyRegistered)
      setConfirmed({
        name: values.name.trim(),
        email: values.email.trim(),
        alreadyRegistered: result.alreadyRegistered,
        cancelToken: result.cancelToken,
      })
      setValues({ name: "", email: "" })
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setErrors(cause.fields)
        // The seat count on screen can be stale if someone else just took the
        // last seat, so pull the event again before the user retries.
        if (cause.status === 409) onRefresh()
      } else {
        setMessage("Something went wrong. Please try again.")
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function copyCancelLink() {
    if (!confirmed) return
    const url = `${window.location.origin}/cancel/${confirmed.cancelToken}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // The clipboard needs a secure context; the field below stays selectable.
    }
  }

  if (event.isPast) {
    return (
      <div className="flex flex-col items-center py-6 text-center">
        <MailX className="h-7 w-7 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">Registration closed</p>
        <p className="mt-1 text-xs text-muted-foreground">
          This event has already taken place.
        </p>
      </div>
    )
  }

  if (event.seatsRemaining <= 0 && !confirmed) {
    return (
      <div className="flex flex-col items-center py-6 text-center">
        <TicketX className="h-7 w-7 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">This event is sold out</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Every seat is taken. Check back in case a spot opens up.
        </p>
      </div>
    )
  }

  if (confirmed) {
    return (
      <div className="animate-fade-in">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-success/10">
          <Check className="h-5 w-5 text-success" />
        </div>
        <h3 className="mt-4 text-base font-semibold tracking-tight">
          {confirmed.alreadyRegistered
            ? "You're already on the list"
            : "You're registered"}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {confirmed.alreadyRegistered ? "That email is already saved for " : "Your seat is saved for "}
          <span className="text-foreground">{confirmed.name}</span> (
          <span className="text-foreground">{confirmed.email}</span>).
        </p>
        {confirmed.cancelToken && (
          <div className="mt-4 rounded-lg border bg-muted/30 p-3">
            <p className="text-xs font-medium">Your private cancellation link</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Changed your plans? Keep this link to release your seat. Anyone
              who has it can cancel this registration, so don&apos;t share it.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <Input
                readOnly
                aria-label="Cancellation link"
                value={`${window.location.origin}/cancel/${confirmed.cancelToken}`}
                onFocus={(inputEvent) => inputEvent.currentTarget.select()}
                className="text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => void copyCancelLink()}
              >
                {copied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        {!confirmed.alreadyRegistered && (
          <Button
            variant="outline"
            className="mt-5 w-full"
            onClick={() => {
              setConfirmed(null)
              setCopied(false)
            }}
          >
            Register another person
          </Button>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="name">Your name</Label>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          placeholder="Jordan Lee"
          value={values.name}
          onChange={(inputEvent) => update("name", inputEvent.target.value)}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "name-error" : undefined}
          className={
            errors.name
              ? "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/25"
              : undefined
          }
        />
        {errors.name && (
          <p id="name-error" className="text-xs text-destructive">
            {errors.name}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="jordan@example.com"
          value={values.email}
          onChange={(inputEvent) => update("email", inputEvent.target.value)}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "email-error" : undefined}
          className={
            errors.email
              ? "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/25"
              : undefined
          }
        />
        {errors.email && (
          <p id="email-error" className="text-xs text-destructive">
            {errors.email}
          </p>
        )}
      </div>

      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitting ? "Reserving…" : "Reserve a seat"}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        No account needed — just your name and email.
      </p>
    </form>
  )
}
