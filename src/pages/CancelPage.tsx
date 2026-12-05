import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MapPin,
  TicketX,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { api, ApiError } from "@/lib/api"
import { formatFullDate } from "@/lib/format"
import type { CancellationLookup } from "@/lib/types"

type Status = "loading" | "ready" | "cancelled" | "invalid" | "error"

const TOKEN_PATTERN = /^[0-9a-f]{48}$/

export function CancelPage() {
  const { token } = useParams()
  const [status, setStatus] = useState<Status>("loading")
  const [cancellation, setCancellation] = useState<CancellationLookup | null>(
    null,
  )
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!token || !TOKEN_PATTERN.test(token)) {
      setStatus("invalid")
      return
    }

    let cancelled = false
    setStatus("loading")

    api
      .cancelLookup(token)
      .then((data) => {
        if (cancelled) return
        setCancellation(data.cancellation)
        setStatus("ready")
      })
      .catch((cause) => {
        if (cancelled) return
        if (cause instanceof ApiError && cause.status === 404) {
          setStatus("invalid")
        } else {
          setMessage(
            cause instanceof ApiError
              ? cause.message
              : "Couldn't load this link. Please try again.",
          )
          setStatus("error")
        }
      })

    return () => {
      cancelled = true
    }
  }, [token])

  async function handleCancel() {
    if (!token) return
    setMessage("")
    setSubmitting(true)
    try {
      await api.cancelRegistration(token)
      setStatus("cancelled")
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        setStatus("invalid")
      } else {
        setMessage(
          cause instanceof ApiError
            ? cause.message
            : "Something went wrong. Please try again.",
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  function BackButton() {
    return (
      <Button asChild variant="outline" className="mt-6">
        <Link to="/events">
          <ArrowLeft className="h-4 w-4" />
          Back to events
        </Link>
      </Button>
    )
  }

  if (status === "loading") {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  if (status === "cancelled") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
          <CheckCircle2 className="h-6 w-6 text-success" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          Your seat has been released
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          We&apos;ve freed your seat for someone else. You can register again if
          you change your mind.
        </p>
        <BackButton />
      </div>
    )
  }

  if (status === "invalid") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <TicketX className="h-6 w-6 text-muted-foreground" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          This link can&apos;t be used
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This cancellation link is invalid or has already been used. If you
          still need to change your plans, contact the event organizer.
        </p>
        <BackButton />
      </div>
    )
  }

  if (status === "error") {
    return (
      <div className="mx-auto max-w-md py-20">
        <Alert variant="destructive">
          <AlertDescription>
            {message || "Couldn't load this link. Please try again."}
          </AlertDescription>
        </Alert>
        <BackButton />
      </div>
    )
  }

  if (!cancellation) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          This link can&apos;t be used
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This cancellation link is invalid or has already been used.
        </p>
        <BackButton />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-md animate-fade-in py-12">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cancel your seat</CardTitle>
          <CardDescription>
            This releases your seat for {cancellation.eventTitle}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
            <div className="flex items-start gap-2.5">
              <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Date &amp; time</p>
                <p className="mt-0.5 font-medium leading-snug">
                  {formatFullDate(cancellation.eventDate)}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Location</p>
                <p className="mt-0.5 font-medium leading-snug">
                  {cancellation.eventLocation}
                </p>
              </div>
            </div>
          </div>

          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}

          <p className="text-sm text-muted-foreground">
            Cancelling is immediate and cannot be undone. To keep your seat, just
            leave this page.
          </p>

          <div className="flex flex-col gap-2">
            <Button
              variant="destructive"
              className="w-full"
              onClick={() => void handleCancel()}
              disabled={submitting}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? "Cancelling…" : "Yes, cancel my seat"}
            </Button>
            <Button asChild variant="ghost" className="w-full">
              <Link to={`/events/${cancellation.eventId}`}>Keep my seat</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
