import { Check, Copy, Loader2, MailX, Share2 } from "lucide-react"
import { useEffect, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError } from "@/lib/api"
import type { Event, FieldErrors, WaitlistStatus } from "@/lib/types"

interface RegisterFormProps {
  event: Event
  refToken?: string
  onRefresh: () => void
}

interface Confirmation {
  email: string
  waiting: boolean
  alreadyRegistered: boolean
  inviteToken: string | null
  cancelToken: string | null
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to legacy copy fallback.
  }

  try {
    const area = document.createElement("textarea")
    area.value = text
    area.setAttribute("readonly", "")
    area.style.position = "fixed"
    area.style.opacity = "0"
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand("copy")
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function RegisterForm({
  event,
  refToken,
  onRefresh,
}: RegisterFormProps) {
  const [values, setValues] = useState({ name: "", email: "" })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [confirmed, setConfirmed] = useState<Confirmation | null>(null)
  const [copiedInvite, setCopiedInvite] = useState(false)
  const [copiedCancel, setCopiedCancel] = useState(false)

  useEffect(() => {
    if (!copiedInvite) return
    const timer = window.setTimeout(() => setCopiedInvite(false), 2500)
    return () => window.clearTimeout(timer)
  }, [copiedInvite])

  useEffect(() => {
    if (!copiedCancel) return
    const timer = window.setTimeout(() => setCopiedCancel(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copiedCancel])

  const [entry, setEntry] = useState<WaitlistStatus | null>(null)
  const [checkSavedReceipt, setCheckSavedReceipt] = useState(true)
  const [statusError, setStatusError] = useState(false)

  useEffect(() => {
    if (!checkSavedReceipt || event.isPast) return
    let active = true
    let timer: number
    async function check() {
      let retry = true
      try {
        const result = await api.waitlistStatus(event.id)
        if (!active) return
        setEntry(result.entry)
        setStatusError(false)
        retry = result.entry?.status === "waiting"
      } catch {
        if (active) setStatusError(true)
      } finally {
        if (active && retry) timer = window.setTimeout(check, 15000)
      }
    }
    void check()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [event.id, event.isPast, checkSavedReceipt, confirmed])

  function update(field: "name" | "email", value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleShareInvite() {
    if (!confirmed?.inviteToken) return
    const url = `${window.location.origin}/events/${event.id}?ref=${encodeURIComponent(confirmed.inviteToken)}`
    const ok = await copyText(url)
    if (ok) setCopiedInvite(true)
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
        ...(refToken ? { ref: refToken } : {}),
      })
      onRefresh()
      setEntry(null)
      setStatusError(false)
      setCheckSavedReceipt(result.status === "waiting" && !result.alreadyRegistered)
      setConfirmed({
        email: values.email.trim(),
        waiting: result.status === "waiting",
        alreadyRegistered: result.alreadyRegistered,
        inviteToken: result.inviteToken,
        cancelToken: result.cancelToken,
      })
      setCopiedInvite(false)
      setCopiedCancel(false)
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
    if (!confirmed?.cancelToken) return
    const url = `${window.location.origin}/cancel/${confirmed.cancelToken}`
    const ok = await copyText(url)
    if (ok) setCopiedCancel(true)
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

  if (entry || confirmed) {
    const waiting = entry ? entry.status === "waiting" : confirmed?.waiting
    let title = "Your seat is confirmed"
    let detail = `A seat is reserved for ${confirmed?.email}.`
    if (waiting) {
      title = "You're on the waitlist"
      detail = "Seats are offered in the order people joined. This page updates automatically."
      if (entry?.position) {
        detail = `You're number ${entry.position} in line. Check this page in this browser for your confirmation.`
      } else if (confirmed?.alreadyRegistered) {
        detail = "This email is already in the queue. Check the event page in the browser used to join."
      }
    } else if (entry) {
      title = "A seat opened up. You're confirmed!"
      detail = "You have been promoted from the waitlist."
    }
    return (
      <div className="animate-fade-in">
        <div role="status">
          <Check className="h-6 w-6 text-success" />
          <h3 className="mt-3 text-base font-semibold">{title}</h3>
          <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
        </div>
        {statusError && <p role="status" className="mt-2 text-sm">Couldn't refresh your status. Retrying…</p>}
        <div className="mt-5 space-y-2">
          {!waiting && confirmed?.inviteToken && (
            <Button
              type="button"
              className="w-full"
              onClick={handleShareInvite}
            >
              {copiedInvite ? (
                <>
                  <Check className="h-4 w-4" />
                  Invite link copied
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" />
                  Share invite
                </>
              )}
            </Button>
          )}
          {!waiting && confirmed?.cancelToken && (
            <div className="rounded-lg border bg-muted/30 p-3">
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
                  {copiedCancel ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copiedCancel ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          )}
          {(!waiting || confirmed?.alreadyRegistered) && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setCheckSavedReceipt(false)
                setEntry(null)
                setConfirmed(null)
                setStatusError(false)
                setCopiedInvite(false)
                setCopiedCancel(false)
              }}
            >
              Register another person
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {statusError && <p role="status" className="text-sm">Couldn't check your previous waitlist status. Retrying…</p>}
      {event.seatsRemaining === 0 && (
        <p className="text-sm text-muted-foreground">Every seat is taken. Join the waitlist and we’ll save you a seat when it’s your turn.</p>
      )}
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
          <p id="name-error" role="alert" className="text-xs text-destructive">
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
          <p id="email-error" role="alert" className="text-xs text-destructive">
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
        {submitting ? "Submitting…" : event.seatsRemaining === 0 ? "Join waitlist" : "Reserve a seat"}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        No account needed — just your name and email.
      </p>
    </form>
  )
}
