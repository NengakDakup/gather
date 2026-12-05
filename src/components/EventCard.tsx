import { ArrowUpRight, CalendarDays, MapPin } from "lucide-react"
import { Link } from "react-router-dom"

import { DateBlock } from "@/components/DateBlock"
import { Badge } from "@/components/ui/badge"
import { formatEventDate, seatsLabel } from "@/lib/format"
import type { Event } from "@/lib/types"

function seatsVariant(event: Event) {
  if (event.seatsRemaining <= 0) return "destructive" as const
  if (event.seatsRemaining <= 3) return "warning" as const
  return "muted" as const
}

export function EventCard({ event }: { event: Event }) {
  const fillPercent = Math.min(
    100,
    Math.round((event.registered / event.capacity) * 100),
  )

  return (
    <Link
      to={`/events/${event.id}`}
      className="group flex flex-col rounded-lg border bg-card p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_10px_28px_-16px_rgba(6,82,92,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <DateBlock date={event.date} />
        <div className="flex flex-col items-end gap-1.5">
          {event.isPast ? (
            <Badge variant="muted">Past event</Badge>
          ) : (
            <Badge variant={seatsVariant(event)}>
              {seatsLabel(event.seatsRemaining)}
            </Badge>
          )}
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {event.category}
          </span>
        </div>
      </div>

      <h2 className="mt-4 text-[15px] font-semibold tracking-tight">
        {event.title}
      </h2>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
        {event.description}
      </p>

      <div className="mt-4 flex items-end justify-between gap-4 border-t pt-3">
        <div className="min-w-0 flex-1 space-y-1.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            <span>{formatEventDate(event.date)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{event.location}</span>
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <div className="h-1 w-full max-w-[120px] overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary/70"
                style={{ width: `${fillPercent}%` }}
              />
            </div>
            <span className="shrink-0 font-mono text-[11px] tabular-nums">
              {event.registered}/{event.capacity}
            </span>
          </div>
        </div>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-primary/70 opacity-60 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 group-focus-visible:opacity-100" />
      </div>
    </Link>
  )
}
