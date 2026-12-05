import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CalendarX2,
  History,
  Plus,
  Search,
  X,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"

import { EventCard } from "@/components/EventCard"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"
import {
  EVENT_CATEGORIES,
  type Event,
  type EventSort,
  type SortOrder,
} from "@/lib/types"
import { cn } from "@/lib/utils"

function EventCardSkeleton() {
  return <div className="h-[248px] animate-pulse rounded-xl border bg-muted/40" />
}

type SortChoice = "recommended" | EventSort

const SORT_LABELS: Record<SortChoice, string> = {
  recommended: "Upcoming first",
  date: "Date",
  title: "Title",
  seats: "Seats left",
  created: "Recently added",
}

function sortForDisplay(a: Event, b: Event): number {
  if (a.isPast !== b.isPast) return a.isPast ? 1 : -1
  return a.isPast
    ? Date.parse(b.date) - Date.parse(a.date)
    : Date.parse(a.date) - Date.parse(b.date)
}

export function EventsPage() {
  const [events, setEvents] = useState<Event[] | null>(null)
  const [error, setError] = useState("")
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("All")
  const [showPast, setShowPast] = useState(false)
  const [sort, setSort] = useState<SortChoice>("recommended")
  const [order, setOrder] = useState<SortOrder>("asc")

  function load() {
    setError("")
    setEvents(null)
    api
      .listEvents(true, sort === "recommended" ? undefined : { sort, order })
      .then((data) => setEvents(data.events))
      .catch((cause) => {
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't load events. Please try again.",
        )
        setEvents([])
      })
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, order])

  const categories = useMemo(() => {
    if (!events) return []
    const present = new Set(events.map((event) => event.category))
    return EVENT_CATEGORIES.filter((item) => present.has(item))
  }, [events])

  const filtered = useMemo(() => {
    if (!events) return []
    const needle = query.trim().toLowerCase()

    const list = events
      .filter((event) => {
        if (!showPast && event.isPast) return false
        if (category !== "All" && event.category !== category) return false
        if (!needle) return true
        return `${event.title} ${event.description} ${event.location} ${event.category}`
          .toLowerCase()
          .includes(needle)
      })
    // Explicit sorts keep the server's order.
    return sort === "recommended" ? list.sort(sortForDisplay) : list
  }, [events, query, category, showPast, sort])

  const hasFilters = query.trim().length > 0 || category !== "All" || showPast

  return (
    <div className="animate-fade-in">
      <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Events
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Find your next room
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Talks, workshops, critique nights, and the occasional game night.
            Reserve a seat in a few seconds.
          </p>
        </div>
        {events && !error && (
          <p className="text-xs text-muted-foreground">
            {filtered.length} of {events.length}{" "}
            {events.length === 1 ? "event" : "events"}
          </p>
        )}
      </div>

      <div className="mb-6 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(inputEvent) => setQuery(inputEvent.target.value)}
              placeholder="Search by title, place, or topic"
              className="pl-9 pr-9"
              aria-label="Search events"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant={showPast ? "secondary" : "outline"}
            onClick={() => setShowPast((current) => !current)}
            aria-pressed={showPast}
            className="shrink-0"
          >
            <History className="h-4 w-4" />
            {showPast ? "Past included" : "Include past"}
          </Button>
          <div className="flex shrink-0 gap-1">
            <select
              value={sort}
              onChange={(changeEvent) =>
                setSort(changeEvent.target.value as SortChoice)
              }
              aria-label="Sort events"
              className="h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {(Object.keys(SORT_LABELS) as SortChoice[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABELS[key]}
                </option>
              ))}
            </select>
            {sort !== "recommended" && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9"
                onClick={() =>
                  setOrder((current) => (current === "asc" ? "desc" : "asc"))
                }
                aria-label={order === "asc" ? "Ascending" : "Descending"}
                title={order === "asc" ? "Ascending" : "Descending"}
              >
                {order === "asc" ? (
                  <ArrowUpNarrowWide className="h-4 w-4" />
                ) : (
                  <ArrowDownWideNarrow className="h-4 w-4" />
                )}
              </Button>
            )}
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {["All", ...categories].map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                category === item
                  ? "border-foreground/20 bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription className="flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={load}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {events === null ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <EventCardSkeleton />
          <EventCardSkeleton />
          <EventCardSkeleton />
        </div>
      ) : filtered.length === 0 && !error ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
          <CalendarX2 className="h-8 w-8 text-muted-foreground" />
          <h2 className="mt-4 text-base font-medium">
            {hasFilters ? "No events match that" : "No upcoming events"}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {hasFilters
              ? "Try a different search, another category, or include past events."
              : "There's nothing on the calendar right now. Check back soon, or create an event if you're an organizer."}
          </p>
          {hasFilters ? (
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => {
                setQuery("")
                setCategory("All")
                setShowPast(false)
              }}
            >
              Clear filters
            </Button>
          ) : (
            <Button asChild variant="outline" className="mt-5">
              <Link to="/organizer">
                <Plus className="h-4 w-4" />
                Open organizer
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((event) => (
            <EventCard key={event.id} event={event} />
          ))}
        </div>
      )}
    </div>
  )
}
