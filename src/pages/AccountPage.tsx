import { CheckCircle2, Loader2, LogOut, Ticket } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { Link, Navigate, useNavigate } from "react-router-dom"

import { DateBlock } from "@/components/DateBlock"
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
import { formatEventDate } from "@/lib/format"
import { useSession } from "@/lib/session"
import type { FieldErrors, MyRegistration } from "@/lib/types"

function ProfileCard() {
  const { organizer, setOrganizer } = useSession()
  const [name, setName] = useState(organizer?.name ?? "")
  const [email, setEmail] = useState(organizer?.email ?? "")
  const [fields, setFields] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  if (!organizer) return null
  const account = organizer

  const unchanged =
    name.trim() === account.name && email.trim().toLowerCase() === account.email

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setFields({})
    setMessage("")
    setSaved(false)

    const clientErrors: FieldErrors = {}
    if (name.trim().length < 2) {
      clientErrors.name = "Enter your name."
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      clientErrors.email = "Enter a valid email address."
    }
    if (Object.keys(clientErrors).length > 0) {
      setFields(clientErrors)
      return
    }

    setSaving(true)

    try {
      const data = await api.updateProfile({
        id: account.id,
        name: name.trim(),
        email: email.trim(),
      })
      if (data.organizer.id === account.id) setOrganizer(data.organizer)
      setSaved(true)
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setFields(cause.fields)
      } else {
        setMessage("Something went wrong. Please try again.")
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Profile</CardTitle>
        <CardDescription>
          Your name appears on registrations. Seats are matched to this email.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              autoComplete="name"
              value={name}
              onChange={(inputEvent) => {
                setName(inputEvent.target.value)
                setSaved(false)
                if (fields.name) {
                  setFields((current) => {
                    const next = { ...current }
                    delete next.name
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fields.name)}
              aria-describedby={fields.name ? "profile-name-error" : undefined}
            />
            {fields.name && (
              <p
                id="profile-name-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {fields.name}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-email">Email</Label>
            <Input
              id="profile-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(inputEvent) => {
                setEmail(inputEvent.target.value)
                setSaved(false)
                if (fields.email) {
                  setFields((current) => {
                    const next = { ...current }
                    delete next.email
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fields.email)}
              aria-describedby={fields.email ? "profile-email-error" : undefined}
            />
            {fields.email && (
              <p
                id="profile-email-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {fields.email}
              </p>
            )}
          </div>

          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          {saved && (
            <Alert variant="success">
              <CheckCircle2 />
              <AlertDescription>Profile saved.</AlertDescription>
            </Alert>
          )}

          <Button type="submit" disabled={saving || unchanged}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function SeatsCard() {
  const { organizer } = useSession()
  const [registrations, setRegistrations] = useState<MyRegistration[] | null>(
    null,
  )
  const [error, setError] = useState("")
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setRegistrations(null)
    setError("")
    api
      .myRegistrations()
      .then((data) => {
        if (!cancelled) setRegistrations(data.registrations)
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof ApiError ? cause.message : "Couldn't load your seats.",
        )
        setRegistrations([])
      })
    return () => {
      cancelled = true
    }
  }, [organizer?.email, reloadKey])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">My seats</CardTitle>
        <CardDescription>
          Every event reserved with {organizer?.email}.
        </CardDescription>
      </CardHeader>
      <CardContent>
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
        {registrations === null && !error ? (
          <div
            className="flex justify-center py-8 text-muted-foreground"
            role="status"
            aria-label="Loading seats"
          >
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !error && registrations && registrations.length === 0 ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed py-10 text-center">
            <Ticket className="h-6 w-6 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No seats yet</p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link to="/events">Browse events</Link>
            </Button>
          </div>
        ) : !error && registrations && registrations.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {registrations.map((registration) => {
              const past = Date.parse(registration.event_date) < Date.now()
              return (
                <li key={registration.id}>
                  <Link
                    to={`/events/${registration.event_id}`}
                    className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <DateBlock date={registration.event_date} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {registration.event_title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatEventDate(registration.event_date)} ·{" "}
                        {registration.event_location}
                      </p>
                    </div>
                    {past && <Badge variant="muted">Past</Badge>}
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function AccountPage() {
  const { organizer, loading, setOrganizer } = useSession()
  const navigate = useNavigate()

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }
  if (!organizer) return <Navigate to="/login" replace />

  async function handleLogout() {
    try {
      await api.logout()
    } finally {
      setOrganizer(null)
      navigate("/")
    }
  }

  return (
    <div className="animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Account
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Hi, {organizer.name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {organizer.role === "organizer"
              ? "Organizer account"
              : "Attendee account · organizer tools are enabled by the Gather team"}
          </p>
        </div>
        <div className="flex gap-2">
          {organizer.role === "organizer" && (
            <Button asChild variant="outline">
              <Link to="/organizer">Open dashboard</Link>
            </Button>
          )}
          <Button variant="outline" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <SeatsCard />
        <ProfileCard />
      </div>
    </div>
  )
}
