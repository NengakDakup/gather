import { CalendarPlus, Download, ExternalLink } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  downloadEventIcs,
  googleCalendarUrl,
} from "@/lib/calendar"
import type { Event } from "@/lib/types"

export function AddToCalendar({ event }: { event: Event }) {
  const eventUrl = `${window.location.origin}/events/${event.id}`

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <CalendarPlus className="h-4 w-4" />
        Add to calendar
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => downloadEventIcs(event, { url: eventUrl })}
      >
        <Download className="h-4 w-4" />
        Download .ics
      </Button>
      <Button asChild variant="outline" size="sm">
        <a
          href={googleCalendarUrl(event, { url: eventUrl })}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink className="h-4 w-4" />
          Google Calendar
        </a>
      </Button>
    </div>
  )
}
