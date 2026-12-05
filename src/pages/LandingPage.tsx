import {
  ArrowRight,
  ArrowUpRight,
  CalendarX2,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Link } from "react-router-dom"

import { EventCard } from "@/components/EventCard"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api, ApiError } from "@/lib/api"
import { dayOfMonth, monthShort, seatsLabel } from "@/lib/format"
import { useSession } from "@/lib/session"
import type { Event } from "@/lib/types"

const capabilities = [
  {
    index: "01",
    title: "Atomic seats & FIFO waitlists",
    body: "Every reservation checks capacity in one database transaction. When a seat opens or capacity rises, the next guest in line is promoted automatically.",
  },
  {
    index: "02",
    title: "Private guest lists & signed invites",
    body: "Mark an event invite-only, paste or import an email list, and share a single high-entropy link that verifies guests without exposing the roster.",
  },
  {
    index: "03",
    title: "Self-service cancel, calendar & D1 analytics",
    body: "Guests get private cancellation links and .ics downloads. Organizers export formula-safe CSVs and track fill rates over time directly from D1.",
  },
]

export function LandingPage() {
  const { organizer } = useSession()
  const isOrganizer = organizer?.role === "organizer"
  const home = organizer ? (isOrganizer ? "/organizer" : "/account") : "/signup"
  const homeLabel = isOrganizer ? "Open your dashboard" : "Open your account"
  const [events, setEvents] = useState<Event[] | null>(null)
  const [error, setError] = useState("")
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setEvents(null)
    setError("")

    api
      .listEvents(true)
      .then((data) => {
        if (!cancelled) setEvents(data.events)
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't load upcoming events.",
        )
        setEvents([])
      })

    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const upcoming = events?.filter((event) => !event.isPast) ?? []
  const seatsOpen = upcoming.reduce(
    (total, event) => total + event.seatsRemaining,
    0,
  )
  const registered =
    events?.reduce((total, event) => total + event.registered, 0) ?? 0

  return (
    <div className="animate-fade-in">
      <section className="pb-14 pt-2 sm:pb-20 sm:pt-8" data-enter>
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-12">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
              Event operations for small teams
            </p>

            <h1 className="mt-4 text-balance font-display text-4xl font-normal leading-[1.04] tracking-[-0.04em] sm:text-5xl lg:text-[56px]">
              Run community events and guest lists in one place.
            </h1>

            <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              Publish open or invite-only events, cap capacity without overselling,
              promote waitlists in order, and see who is coming without touching a
              spreadsheet.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button asChild size="lg" className="w-full sm:w-auto">
                <Link to="/events">
                  Browse upcoming events
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="w-full sm:w-auto"
              >
                <Link to={home}>
                  {organizer ? homeLabel : "Host an event"}
                </Link>
              </Button>
            </div>

            {events === null ? (
              <div
                className="mt-9 grid max-w-md grid-cols-3 gap-4 border-t pt-6"
                aria-hidden="true"
              >
                <div className="h-12 animate-pulse rounded bg-secondary" />
                <div className="h-12 animate-pulse rounded bg-secondary" />
                <div className="h-12 animate-pulse rounded bg-secondary" />
              </div>
            ) : (
              !error &&
              events.length > 0 && (
                <dl className="mt-9 grid max-w-md grid-cols-3 gap-4 border-t pt-6">
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Upcoming
                    </dt>
                    <dd className="mt-1 font-display text-2xl font-medium tabular-nums tracking-tight">
                      {upcoming.length}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Open seats
                    </dt>
                    <dd className="mt-1 font-display text-2xl font-medium tabular-nums tracking-tight">
                      {seatsOpen}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Booked
                    </dt>
                    <dd className="mt-1 font-display text-2xl font-medium tabular-nums tracking-tight">
                      {registered}
                    </dd>
                  </div>
                </dl>
              )
            )}
          </div>

          {/* Live product surface on screen one */}
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b bg-secondary/60 px-4 py-2.5">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Live schedule
              </span>
              <Link
                to="/events"
                className="font-mono text-[11px] text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                All events
              </Link>
            </div>

            {events === null ? (
              <div className="divide-y p-4" aria-hidden="true">
                <div className="h-16 animate-pulse rounded bg-secondary/70" />
                <div className="mt-3 h-16 animate-pulse rounded bg-secondary/70" />
                <div className="mt-3 h-16 animate-pulse rounded bg-secondary/70" />
              </div>
            ) : error ? (
              <div className="p-4">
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
              </div>
            ) : upcoming.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <CalendarX2 className="mx-auto h-6 w-6 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">
                  No upcoming events scheduled
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Browse the archive or publish a new event.
                </p>
              </div>
            ) : (
              <ul className="divide-y">
                {upcoming.slice(0, 4).map((event) => {
                  const pct = Math.min(
                    100,
                    Math.round((event.registered / event.capacity) * 100),
                  )
                  return (
                    <li key={event.id}>
                      <Link
                        to={`/events/${event.id}`}
                        className="group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-secondary/45 focus-visible:bg-secondary/60 focus-visible:outline-none"
                      >
                        <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-md border bg-secondary/70 font-mono">
                          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                            {monthShort(event.date)}
                          </span>
                          <span className="text-sm font-medium leading-none">
                            {dayOfMonth(event.date)}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium tracking-tight">
                              {event.title}
                            </p>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                          </div>
                          <div className="mt-1.5 flex items-center gap-2.5">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <Badge
                              variant={
                                event.seatsRemaining <= 0
                                  ? "destructive"
                                  : event.seatsRemaining <= 3
                                    ? "warning"
                                    : "muted"
                              }
                              className="shrink-0 font-mono text-[10px]"
                            >
                              {seatsLabel(event.seatsRemaining)}
                            </Badge>
                          </div>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="border-t pt-12">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Next on the calendar
            </p>
            <h2 className="mt-1 font-display text-2xl font-normal tracking-tight">
              Happening soon
            </h2>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/events">
              View all events
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>

        {error ? (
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
        ) : events === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="h-[248px] animate-pulse rounded-lg border bg-secondary/60" />
            <div className="h-[248px] animate-pulse rounded-lg border bg-secondary/60" />
            <div className="h-[248px] animate-pulse rounded-lg border bg-secondary/60" />
          </div>
        ) : upcoming.length === 0 ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed px-6 py-12 text-center">
            <CalendarX2 className="h-7 w-7 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No upcoming events right now</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              Check back soon or browse past events on the calendar.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link to="/events">Browse calendar</Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.slice(0, 3).map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )}
      </section>

      <section className="mt-16 border-t pt-12">
        <div className="grid gap-8 sm:grid-cols-3">
          {capabilities.map(({ index, title, body }) => (
            <div key={index} className="border-t border-primary/20 pt-4">
              <span className="font-mono text-xs text-muted-foreground">
                {index}
              </span>
              <h3 className="mt-2 font-display text-base font-medium tracking-tight">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16 flex flex-col items-start justify-between gap-6 rounded-lg bg-primary p-7 text-primary-foreground sm:flex-row sm:items-center sm:p-10">
        <div className="max-w-xl">
          <h2 className="font-display text-2xl font-normal tracking-tight">
            Ready to host your next event?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-primary-foreground/80">
            Create an account to track your seats or manage drafts, waitlists,
            private guest lists, and D1 analytics from one organizer dashboard.
          </p>
        </div>
        <Button
          asChild
          size="lg"
          variant="secondary"
          className="shrink-0 bg-primary-foreground text-primary hover:bg-primary-foreground/90"
        >
          <Link to={home}>
            {organizer ? homeLabel : "Create your account"}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </section>
    </div>
  )
}
