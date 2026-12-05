import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Loader2,
  Minus,
  TrendingUp,
} from "lucide-react"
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
import { formatEventDate, formatShortDate } from "@/lib/format"
import type {
  Event,
  EventAnalytics,
  RegistrationTimelinePoint,
} from "@/lib/types"
import { cn } from "@/lib/utils"

interface AnalyticsDialogProps {
  event: Event | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectEvent?: (eventId: number) => void
}

type ChartMode = "daily" | "cumulative"

function formatUtcDay(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number)
  if (!year || !month || !day) return dateStr
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(
    undefined,
    {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    },
  )
}

function formatPercent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`
}

function RegistrationsChart({
  points,
  capacity,
}: {
  points: RegistrationTimelinePoint[]
  capacity: number
}) {
  const [mode, setMode] = useState<ChartMode>("daily")
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  useEffect(() => {
    setActiveIndex(null)
  }, [points])

  if (points.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed py-8 text-center">
        <TrendingUp className="h-5 w-5 text-muted-foreground" />
        <p className="mt-2 text-sm font-medium">No registrations yet</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Daily registration activity will appear here once attendees sign up.
        </p>
      </div>
    )
  }

  const width = 520
  const height = 160
  const padLeft = 34
  const padRight = 14
  const padTop = 14
  const padBottom = 26
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const values = points.map((p) => (mode === "daily" ? p.count : p.cumulative))
  const maxVal = Math.max(
    1,
    ...values,
    mode === "cumulative" ? capacity : 0,
  )
  const midVal = Math.round(maxVal / 2)

  const selected =
    activeIndex !== null && points[activeIndex]
      ? points[activeIndex]
      : points[points.length - 1]

  const xForIndex = (i: number) => {
    if (points.length === 1) return padLeft + plotW / 2
    return padLeft + (i / (points.length - 1)) * plotW
  }

  const yForValue = (val: number) => padTop + plotH - (val / maxVal) * plotH

  const barStep = plotW / points.length
  const barWidth = Math.min(36, Math.max(8, barStep * 0.58))

  const linePath = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${xForIndex(i).toFixed(1)} ${yForValue(p.cumulative).toFixed(1)}`,
    )
    .join(" ")

  const areaPath =
    points.length > 1
      ? `${linePath} L ${xForIndex(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xForIndex(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : ""

  const labelIndices =
    points.length <= 5
      ? points.map((_, i) => i)
      : [0, Math.floor((points.length - 1) / 2), points.length - 1]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {formatUtcDay(selected.date)}
          </span>
          {" · "}
          {selected.count} {selected.count === 1 ? "sign-up" : "sign-ups"} that
          day · {selected.cumulative} total
        </div>
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
          <button
            type="button"
            onClick={() => setMode("daily")}
            className={cn(
              "rounded px-2 py-0.5 text-xs font-medium transition-colors",
              mode === "daily"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Daily
          </button>
          <button
            type="button"
            onClick={() => setMode("cumulative")}
            className={cn(
              "rounded px-2 py-0.5 text-xs font-medium transition-colors",
              mode === "cumulative"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Cumulative
          </button>
        </div>
      </div>

      <div className="rounded-lg border bg-muted/20 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full overflow-visible"
          role="img"
          aria-label={
            mode === "daily"
              ? "Daily registrations over time"
              : "Cumulative registrations over time"
          }
        >
          {[0, midVal, maxVal].map((tick) => {
            const y = yForValue(tick)
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-border"
                  strokeDasharray={tick === 0 ? undefined : "3 3"}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px]"
                >
                  {tick}
                </text>
              </g>
            )
          })}

          {mode === "cumulative" && capacity > 0 && (
            <g>
              <line
                x1={padLeft}
                y1={yForValue(capacity)}
                x2={width - padRight}
                y2={yForValue(capacity)}
                className="stroke-primary/40"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <text
                x={width - padRight}
                y={yForValue(capacity) - 4}
                textAnchor="end"
                className="fill-primary text-[10px] font-medium"
              >
                Capacity ({capacity})
              </text>
            </g>
          )}

          {mode === "daily" ? (
            points.map((point, i) => {
              const cx = padLeft + barStep * i + barStep / 2
              const y = yForValue(point.count)
              const h = Math.max(2, padTop + plotH - y)
              const isSelected =
                activeIndex === i ||
                (activeIndex === null && i === points.length - 1)
              return (
                <g
                  key={point.date}
                  className="cursor-pointer"
                  onMouseEnter={() => setActiveIndex(i)}
                  onFocus={() => setActiveIndex(i)}
                  tabIndex={0}
                >
                  <rect
                    x={cx - barWidth / 2}
                    y={y}
                    width={barWidth}
                    height={h}
                    rx={3}
                    className={cn(
                      "transition-colors",
                      isSelected ? "fill-primary" : "fill-primary/65",
                    )}
                  />
                  <title>{`${formatUtcDay(point.date)}: ${point.count} registered (${point.cumulative} total)`}</title>
                </g>
              )
            })
          ) : (
            <>
              {areaPath && (
                <path d={areaPath} className="fill-primary/10" />
              )}
              {points.length > 1 && (
                <path
                  d={linePath}
                  fill="none"
                  className="stroke-primary"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {points.map((point, i) => {
                const cx = xForIndex(i)
                const cy = yForValue(point.cumulative)
                const isSelected =
                  activeIndex === i ||
                  (activeIndex === null && i === points.length - 1)
                return (
                  <g
                    key={point.date}
                    className="cursor-pointer"
                    onMouseEnter={() => setActiveIndex(i)}
                    onFocus={() => setActiveIndex(i)}
                    tabIndex={0}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? 4.5 : 3}
                      className="fill-primary stroke-background"
                      strokeWidth={1.5}
                    />
                    <title>{`${formatUtcDay(point.date)}: ${point.cumulative} total (+${point.count})`}</title>
                  </g>
                )
              })}
            </>
          )}

          {labelIndices.map((idx) => {
            const x =
              mode === "daily"
                ? padLeft + barStep * idx + barStep / 2
                : xForIndex(idx)
            return (
              <text
                key={points[idx].date}
                x={x}
                y={height - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {formatUtcDay(points[idx].date)}
              </text>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

export function AnalyticsDialog({
  event,
  open,
  onOpenChange,
  onSelectEvent,
}: AnalyticsDialogProps) {
  const [analytics, setAnalytics] = useState<EventAnalytics | null>(null)
  const [error, setError] = useState("")
  const [reloadNonce, setReloadNonce] = useState(0)

  useEffect(() => {
    if (!open || !event) return

    let cancelled = false
    setAnalytics(null)
    setError("")

    api
      .eventAnalytics(event.id)
      .then((data) => {
        if (!cancelled) setAnalytics(data.analytics)
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't load analytics. Please try again.",
        )
      })

    return () => {
      cancelled = true
    }
  }, [open, event, reloadNonce])

  const delta = analytics?.comparison.fillRateDelta ?? null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Event analytics
            </DialogTitle>
            {analytics && (
              <Badge variant="muted">{analytics.event.category}</Badge>
            )}
            {analytics?.event.isPast && <Badge variant="muted">Past</Badge>}
            {analytics &&
              !analytics.event.isPast &&
              analytics.summary.seatsRemaining <= 0 && (
                <Badge variant="destructive">Full</Badge>
              )}
          </div>
          <DialogDescription>
            {event
              ? `${event.title} · ${formatEventDate(event.date)}`
              : "Registration performance and comparison"}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {analytics === null && !error ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : analytics ? (
          <div className="space-y-6">
            {/* KPI summary cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Registered</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">
                  {analytics.summary.registered}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  of {analytics.summary.capacity} capacity
                </p>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Fill rate</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">
                  {formatPercent(analytics.summary.fillRate)}
                </p>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.min(100, analytics.summary.fillRate)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Seats left</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">
                  {analytics.summary.seatsRemaining}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {analytics.summary.seatsRemaining <= 0
                    ? "Sold out"
                    : "available"}
                </p>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Vs your events</p>
                {delta !== null ? (
                  <>
                    <p
                      className={cn(
                        "mt-1 flex items-center gap-0.5 text-xl font-semibold tracking-tight",
                        delta > 0
                          ? "text-success"
                          : delta < 0
                            ? "text-destructive"
                            : "text-foreground",
                      )}
                    >
                      {delta > 0 ? (
                        <ArrowUpRight className="h-4 w-4 shrink-0" />
                      ) : delta < 0 ? (
                        <ArrowDownRight className="h-4 w-4 shrink-0" />
                      ) : (
                        <Minus className="h-4 w-4 shrink-0" />
                      )}
                      {delta > 0 ? "+" : ""}
                      {formatPercent(delta)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Rank #{analytics.comparison.rankByFillRate} of{" "}
                      {analytics.comparison.totalEvents}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-xl font-semibold tracking-tight">
                      —
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Only event
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Registrations over time */}
            <section>
              <h3 className="mb-2 text-sm font-semibold tracking-tight">
                Registrations over time
              </h3>
              <RegistrationsChart
                points={analytics.registrationsOverTime}
                capacity={analytics.summary.capacity}
              />
            </section>

            {/* Comparison against organizer's other events */}
            <section>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold tracking-tight">
                  Compared to your other events
                </h3>
                {analytics.comparison.averageFillRate !== null && (
                  <p className="text-xs text-muted-foreground">
                    Other events avg:{" "}
                    <span className="font-medium text-foreground">
                      {formatPercent(analytics.comparison.averageFillRate)}
                    </span>{" "}
                    fill ·{" "}
                    <span className="font-medium text-foreground">
                      {analytics.comparison.averageRegistered}
                    </span>{" "}
                    registered
                  </p>
                )}
              </div>

              {analytics.comparison.otherEventCount === 0 ? (
                <div className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                  Create another event to compare fill rates and sign-ups across
                  your events.
                </div>
              ) : (
                <ul className="divide-y overflow-hidden rounded-lg border">
                  {analytics.comparison.events.map((item) => {
                    const avg = analytics.comparison.averageFillRate
                    const interactive = !item.isCurrent && Boolean(onSelectEvent)
                    return (
                      <li
                        key={item.id}
                        className={cn(
                          "px-3 py-2.5",
                          item.isCurrent ? "bg-primary/5" : "bg-card",
                        )}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            {interactive ? (
                              <button
                                type="button"
                                onClick={() => onSelectEvent?.(item.id)}
                                className="truncate text-left text-sm font-medium hover:text-primary hover:underline"
                              >
                                {item.title}
                              </button>
                            ) : (
                              <span className="truncate text-sm font-medium">
                                {item.title}
                              </span>
                            )}
                            {item.isCurrent && (
                              <Badge variant="default" className="shrink-0">
                                This event
                              </Badge>
                            )}
                            {item.isPast && (
                              <Badge variant="muted" className="shrink-0">
                                Past
                              </Badge>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs">
                            <span className="text-muted-foreground">
                              {item.registered}/{item.capacity}
                            </span>
                            <span className="w-11 text-right font-medium tabular-nums">
                              {formatPercent(item.fillRate)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                item.isCurrent
                                  ? "bg-primary"
                                  : "bg-foreground/25",
                              )}
                              style={{
                                width: `${Math.min(100, item.fillRate)}%`,
                              }}
                            />
                            {avg !== null && (
                              <div
                                className="absolute top-0 h-full w-0.5 bg-foreground/60"
                                style={{ left: `${Math.min(100, avg)}%` }}
                                title={`Other events average: ${formatPercent(avg)}`}
                              />
                            )}
                          </div>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {formatShortDate(item.date)}
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
