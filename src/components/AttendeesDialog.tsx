import { Download, Loader2, Users } from "lucide-react"
import { useEffect, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { api, ApiError } from "@/lib/api"
import { formatShortDate, initials } from "@/lib/format"
import type { Attendee, Event } from "@/lib/types"

interface AttendeesDialogProps {
  event: Event | null
  onSeatReleased: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AttendeesDialog({
  event,
  open,
  onOpenChange,
  onSeatReleased,
}: AttendeesDialogProps) {
  const [result, setResult] = useState<{
    eventId: number
    items: Attendee[]
    waitlist: Attendee[]
  } | null>(null)
  const [releasing, setReleasing] = useState(false)
  const [error, setError] = useState("")
  const [reloadKey, setReloadKey] = useState(0)

  const attendees =
    event && result && result.eventId === event.id ? result.items : null
  const waitlist =
    event && result && result.eventId === event.id ? result.waitlist : []

  useEffect(() => {
    if (!open || !event) {
      setResult(null)
      setError("")
      return
    }

    let cancelled = false
    setResult(null)
    setError("")

    api
      .attendees(event.id)
      .then((data) => {
        if (!cancelled) {
          setResult({
            eventId: event.id,
            items: data.attendees,
            waitlist: data.waitlist,
          })
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't load attendees. Please try again.",
        )
      })

    return () => {
      cancelled = true
    }
  }, [open, event, reloadKey])

  async function release(attendee: Attendee) {
    if (!event || !window.confirm(`Release the seat reserved for ${attendee.name}?`)) return
    setReleasing(true)
    try {
      await api.releaseSeat(event.id, attendee.id)
      setReloadKey((k) => k + 1)
      onSeatReleased()
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Couldn't release the seat.")
    } finally {
      setReleasing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Attendees</DialogTitle>
          <DialogDescription>
            {event ? event.title : "Registrations for this event"}
            {attendees !== null && ` — ${attendees.length} registered`}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setReloadKey((k) => k + 1)}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {attendees === null && !error ? (
          <div
            className="flex items-center justify-center py-10 text-muted-foreground"
            role="status"
            aria-label="Loading attendees"
          >
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : attendees && attendees.length === 0 ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed py-10 text-center">
            <Users className="h-6 w-6 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No registrations yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Attendees will appear here as they sign up.
            </p>
          </div>
        ) : attendees && attendees.length > 0 ? (
          <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
            {attendees.map((attendee) => (
              <li key={attendee.id} className="flex items-center gap-3 px-3 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {initials(attendee.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{attendee.name}</p>
                    {(attendee.referralCount ?? 0) > 0 && (
                      <Badge variant="muted" className="shrink-0">
                        {attendee.referralCount}{" "}
                        {attendee.referralCount === 1 ? "referral" : "referrals"}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {attendee.email}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatShortDate(attendee.created_at)}
                </span>
                {event && !event.isPast && (
                  <Button variant="outline" size="sm" disabled={releasing} onClick={() => void release(attendee)}
                    aria-label={`Release seat for ${attendee.name}`}>Release</Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {attendees && (
          <section>
            <h3 className="text-sm font-medium">Waitlist ({waitlist.length})</h3>
            {waitlist.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No one is waiting.</p> : (
              <ol className="mt-2 list-decimal space-y-2 pl-6 text-sm">
                {waitlist.map((person) => (
                  <li key={person.id}>{person.name} <span className="break-all text-muted-foreground">{person.email}</span></li>
                ))}
              </ol>
            )}
          </section>
        )}

        {event && attendees && attendees.length > 0 && (
          <div className="flex justify-end">
            <Button asChild variant="outline" size="sm">
              <a href={api.attendeesExportUrl(event.id)} download>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
