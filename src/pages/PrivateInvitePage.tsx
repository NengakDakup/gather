import {
  ArrowLeft,
  CalendarDays,
  Check,
  Copy,
  Loader2,
  Lock,
  MailX,
  MapPin,
  Users,
} from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { Link, useParams } from "react-router-dom"

import { AddToCalendar } from "@/components/AddToCalendar"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError } from "@/lib/api"
import { formatFullDate, seatsLabel } from "@/lib/format"
import type { FieldErrors, PrivateInviteEvent } from "@/lib/types"

type PageStatus = "loading" | "ready" | "missing" | "error"
type InviteStep = "verify" | "register" | "confirmed"

export function PrivateInvitePage() {
  const { code } = useParams()
  const [event, setEvent] = useState<PrivateInviteEvent | null>(null)
  const [pageStatus, setPageStatus] = useState<PageStatus>("loading")
  const [reloadKey, setReloadKey] = useState(0)

  const [step, setStep] = useState<InviteStep>("verify")
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [alreadyRegistered, setAlreadyRegistered] = useState(false)
  const [cancelToken, setCancelToken] = useState<string | null>(null)
  const [copiedCancel, setCopiedCancel] = useState(false)

  useEffect(() => {
    if (!code) {
      setPageStatus("missing")
      return
    }

    let cancelled = false
    setPageStatus("loading")

    api
      .getPrivateInvite(code)
      .then((data) => {
        if (cancelled) return
        setEvent(data.event)
        setPageStatus("ready")
      })
      .catch((cause) => {
        if (cancelled) return
        setPageStatus(
          cause instanceof ApiError && cause.status === 404
            ? "missing"
            : "error",
        )
      })

    return () => {
      cancelled = true
    }
  }, [code, reloadKey])

  useEffect(() => {
    if (!copiedCancel) return
    const timer = window.setTimeout(() => setCopiedCancel(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copiedCancel])

  async function handleVerifyEmail(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (!code) return

    setMessage("")
    setErrors({})

    const trimmed = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrors({ email: "Enter a valid email address." })
      return
    }

    setSubmitting(true)
    try {
      const result = await api.checkPrivateGuest(code, trimmed)
      if (!result.admitted) {
        setMessage(
          result.message ??
            "We couldn't verify that email for this invite. Check with the organizer if you think this is a mistake.",
        )
        return
      }

      setEmail(trimmed)
      if (result.alreadyRegistered) {
        setAlreadyRegistered(true)
        setStep("confirmed")
      } else {
        setStep("register")
      }
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setErrors(cause.fields)
      } else {
        setMessage("Something went wrong. Please try again.")
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegister(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (!code) return

    setMessage("")
    setErrors({})

    if (name.trim().length < 2) {
      setErrors({ name: "Enter your name." })
      return
    }

    setSubmitting(true)
    try {
      const result = await api.registerPrivateGuest(code, {
        name: name.trim(),
        email,
      })
      setAlreadyRegistered(result.alreadyRegistered)
      setCancelToken(result.cancelToken)
      setEvent((current) =>
        current
          ? {
              ...current,
              seatsRemaining: result.seatsRemaining,
              registered: current.capacity - result.seatsRemaining,
            }
          : current,
      )
      setStep("confirmed")
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setErrors(cause.fields)
      } else {
        setMessage("Something went wrong. Please try again.")
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function copyCancelLink() {
    if (!cancelToken) return
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/cancel/${cancelToken}`,
      )
      setCopiedCancel(true)
    } catch {
      // Input remains selectable.
    }
  }

  if (pageStatus === "loading") {
    return (
      <div
        className="flex items-center justify-center py-24 text-muted-foreground"
        role="status"
        aria-label="Loading private invite"
      >
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  if (pageStatus === "error") {
    return (
      <div className="mx-auto max-w-md py-20">
        <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-3">
            <span>Couldn&apos;t load this invite. Please try again.</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  if (pageStatus === "missing" || !event) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <Lock className="h-8 w-8 text-muted-foreground" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          Invite not found
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This invite link is not valid or the event is no longer available.
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/events">
            <ArrowLeft className="h-4 w-4" />
            Browse public events
          </Link>
        </Button>
      </div>
    )
  }

  const takenPercent = Math.min(
    100,
    Math.round((event.registered / event.capacity) * 100),
  )

  return (
    <div className="animate-fade-in">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="gap-1">
              <Lock className="h-3 w-3" />
              Private invite
            </Badge>
            <Badge variant="muted">{event.category}</Badge>
            <Badge
              variant={
                event.seatsRemaining <= 0
                  ? "destructive"
                  : event.seatsRemaining <= 3
                    ? "warning"
                    : "muted"
              }
            >
              {seatsLabel(event.seatsRemaining)}
            </Badge>
          </div>

          <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
            {event.title}
          </h1>

          <div className="mt-6 grid gap-4 rounded-xl border bg-muted/30 p-4 text-sm sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Date & time</p>
                <p className="mt-0.5 font-medium leading-snug">
                  {formatFullDate(event.date)}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Location</p>
                <p className="mt-0.5 font-medium leading-snug">
                  {event.location}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Capacity</p>
                <p className="mt-0.5 font-medium leading-snug">
                  {event.capacity} seats
                </p>
              </div>
            </div>
          </div>

          <AddToCalendar
            event={{
              ...event,
              organizer_id: 0,
              status: "published",
              isPrivate: true,
              created_at: "",
            }}
          />

          <p className="mt-4 text-sm text-muted-foreground">
            Hosted by{" "}
            <span className="font-medium text-foreground">
              {event.organizer_name}
            </span>{" "}
            ·{" "}
            <a
              href={`mailto:${event.organizer_email}`}
              className="rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {event.organizer_email}
            </a>
          </p>

          <h2 className="mt-8 text-sm font-medium">About this event</h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-7 text-muted-foreground">
            {event.description}
          </p>
        </div>

        <aside>
          <Card className="lg:sticky lg:top-24">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">
                {step === "verify"
                  ? "Verify your invite"
                  : step === "register"
                    ? "Complete registration"
                    : "Registration confirmed"}
              </CardTitle>
              <CardDescription>
                {event.registered} of {event.capacity} seats taken
              </CardDescription>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${takenPercent}%` }}
                />
              </div>
            </CardHeader>
            <CardContent>
              {event.isPast ? (
                <div className="flex flex-col items-center py-6 text-center">
                  <MailX className="h-7 w-7 text-muted-foreground" />
                  <p className="mt-3 text-sm font-medium">Registration closed</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    This event has already taken place.
                  </p>
                </div>
              ) : step === "verify" ? (
                <form
                  onSubmit={handleVerifyEmail}
                  noValidate
                  className="space-y-4"
                >
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Enter the email address invited by the organizer to unlock
                    registration.
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-email">Invited email</Label>
                    <Input
                      id="invite-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        if (errors.email) setErrors({})
                        if (message) setMessage("")
                      }}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={
                        errors.email ? "invite-email-error" : undefined
                      }
                    />
                    {errors.email && (
                      <p
                        id="invite-email-error"
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {errors.email}
                      </p>
                    )}
                  </div>

                  {message && (
                    <Alert variant="destructive">
                      <AlertDescription>{message}</AlertDescription>
                    </Alert>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={submitting}
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? "Checking…" : "Continue"}
                  </Button>
                </form>
              ) : step === "register" ? (
                <form
                  onSubmit={handleRegister}
                  noValidate
                  className="space-y-4"
                >
                  <p className="text-xs text-muted-foreground">
                    Invite verified for{" "}
                    <span className="font-medium text-foreground">{email}</span>
                    .
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-name">Your name</Label>
                    <Input
                      id="invite-name"
                      autoComplete="name"
                      placeholder="Jordan Lee"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value)
                        if (errors.name) setErrors({})
                      }}
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={
                        errors.name ? "invite-name-error" : undefined
                      }
                    />
                    {errors.name && (
                      <p
                        id="invite-name-error"
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {errors.name}
                      </p>
                    )}
                  </div>

                  {message && (
                    <Alert variant="destructive">
                      <AlertDescription>{message}</AlertDescription>
                    </Alert>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={submitting}
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? "Reserving…" : "Reserve my seat"}
                  </Button>
                </form>
              ) : (
                <div className="space-y-4 animate-fade-in">
                  <div role="status">
                    <Check className="h-6 w-6 text-success" />
                    <h3 className="mt-3 text-base font-semibold">
                      {alreadyRegistered
                        ? "You're already registered"
                        : "Your seat is confirmed"}
                    </h3>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      A seat is reserved for{" "}
                      <span className="font-medium text-foreground">
                        {email}
                      </span>
                      .
                    </p>
                  </div>

                  {cancelToken && (
                    <div className="rounded-lg border bg-muted/30 p-3">
                      <p className="text-xs font-medium">
                        Your private cancellation link
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Keep this link if your plans change. Anyone who has it
                        can cancel this registration.
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <Input
                          readOnly
                          aria-label="Cancellation link"
                          value={`${window.location.origin}/cancel/${cancelToken}`}
                          onFocus={(e) => e.currentTarget.select()}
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
                </div>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
