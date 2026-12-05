import { Check, Copy, Loader2, Lock, Trash2, Upload, UserPlus } from "lucide-react"
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"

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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import type { Event, GuestListEntry, GuestListSummary } from "@/lib/types"

interface GuestListDialogProps {
  event: Event | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseEmailInput(raw: string): { valid: string[]; invalid: string[] } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)

  const seen = new Set<string>()
  const valid: string[] = []
  const invalid: string[] = []

  for (const token of tokens) {
    if (seen.has(token)) continue
    seen.add(token)
    if (EMAIL_RE.test(token)) {
      valid.push(token)
    } else {
      invalid.push(token)
    }
  }
  return { valid, invalid }
}

export function GuestListDialog({
  event,
  open,
  onOpenChange,
}: GuestListDialogProps) {
  const [result, setResult] = useState<{
    eventId: number
    event: Event
    summary: GuestListSummary
    guests: GuestListEntry[]
  } | null>(null)
  const [error, setError] = useState("")
  const [reloadKey, setReloadKey] = useState(0)

  const [rawEmails, setRawEmails] = useState("")
  const [addError, setAddError] = useState("")
  const [addNotice, setAddNotice] = useState("")
  const [adding, setAdding] = useState(false)
  const [removingId, setRemovingId] = useState<number | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  const loaded =
    event && result && result.eventId === event.id ? result : null

  useEffect(() => {
    if (!open || !event) {
      setResult(null)
      setError("")
      setAddError("")
      setAddNotice("")
      setRawEmails("")
      setCopiedLink(false)
      return
    }

    let cancelled = false
    setResult(null)
    setError("")

    api
      .eventGuests(event.id)
      .then((data) => {
        if (!cancelled) {
          setResult({
            eventId: event.id,
            event: data.event,
            summary: data.summary,
            guests: data.guests,
          })
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't load the guest list. Please try again.",
        )
      })

    return () => {
      cancelled = true
    }
  }, [open, event, reloadKey])

  useEffect(() => {
    if (!copiedLink) return
    const timer = window.setTimeout(() => setCopiedLink(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copiedLink])

  const inviteCode = loaded?.event.inviteCode ?? event?.inviteCode ?? null
  const inviteUrl = inviteCode
    ? `${window.location.origin}/invite/${inviteCode}`
    : null

  async function copyInviteLink() {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopiedLink(true)
    } catch {
      // Input remains selectable as fallback.
    }
  }

  async function handleFileImport(changeEvent: ChangeEvent<HTMLInputElement>) {
    const file = changeEvent.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      setRawEmails((current) => (current.trim() ? `${current}\n${text}` : text))
      setAddError("")
    } catch {
      setAddError("Couldn't read that file.")
    } finally {
      changeEvent.target.value = ""
    }
  }

  async function handleAddGuests(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (!event) return

    setAddError("")
    setAddNotice("")

    const { valid, invalid } = parseEmailInput(rawEmails)
    if (valid.length === 0) {
      setAddError("Enter at least one valid email address.")
      return
    }

    setAdding(true)
    try {
      const data = await api.addEventGuests(event.id, valid)
      setResult({
        eventId: event.id,
        event: data.event,
        summary: data.summary,
        guests: data.guests,
      })
      setRawEmails("")
      const parts = [
        `Added ${data.added} ${data.added === 1 ? "guest" : "guests"}.`,
      ]
      if (data.skipped > 0) {
        parts.push(`${data.skipped} already on the list.`)
      }
      if (invalid.length > 0) {
        parts.push(`Skipped ${invalid.length} invalid ${invalid.length === 1 ? "entry" : "entries"}.`)
      }
      setAddNotice(parts.join(" "))
    } catch (cause) {
      setAddError(
        cause instanceof ApiError
          ? cause.message
          : "Couldn't add guests. Please try again.",
      )
    } finally {
      setAdding(false)
    }
  }

  async function handleRemoveGuest(guest: GuestListEntry) {
    if (!event) return
    setRemovingId(guest.id)
    setAddError("")
    setAddNotice("")
    try {
      await api.removeEventGuest(event.id, guest.id)
      setReloadKey((k) => k + 1)
    } catch (cause) {
      setAddError(
        cause instanceof ApiError
          ? cause.message
          : "Couldn't remove that guest. Please try again.",
      )
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-muted-foreground" />
            Private guest list
          </DialogTitle>
          <DialogDescription>
            {event ? event.title : "Manage invited guests for this private event"}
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

        {!loaded && !error ? (
          <div
            className="flex items-center justify-center py-10 text-muted-foreground"
            role="status"
            aria-label="Loading guest list"
          >
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : loaded ? (
          <div className="space-y-5">
            {inviteUrl && (
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs font-medium">Private invite link</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Share this link with invited guests. Only emails on the list below
                  will be admitted.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    readOnly
                    aria-label="Private invite link"
                    value={inviteUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => void copyInviteLink()}
                  >
                    {copiedLink ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedLink ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border bg-card p-3">
                <p className="text-lg font-semibold tabular-nums">
                  {loaded.summary.invited}
                </p>
                <p className="text-xs text-muted-foreground">Invited</p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-lg font-semibold tabular-nums text-success">
                  {loaded.summary.admitted}
                </p>
                <p className="text-xs text-muted-foreground">Admitted</p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-lg font-semibold tabular-nums">
                  {loaded.summary.remaining}
                </p>
                <p className="text-xs text-muted-foreground">Remaining</p>
              </div>
            </div>

            <form onSubmit={handleAddGuests} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="guest-emails">Add or import emails</Label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-within:ring-2 focus-within:ring-ring">
                  <Upload className="h-3.5 w-3.5" />
                  Import .csv / .txt
                  <input
                    type="file"
                    accept=".csv,.txt,text/plain,text/csv"
                    className="sr-only"
                    onChange={(e) => void handleFileImport(e)}
                  />
                </label>
              </div>
              <Textarea
                id="guest-emails"
                rows={3}
                placeholder="Paste emails separated by commas, spaces, or new lines…"
                value={rawEmails}
                onChange={(e) => {
                  setRawEmails(e.target.value)
                  if (addError) setAddError("")
                }}
                aria-invalid={Boolean(addError)}
                aria-describedby={addError ? "guest-emails-error" : undefined}
              />
              {addError && (
                <p
                  id="guest-emails-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {addError}
                </p>
              )}
              {addNotice && (
                <p role="status" className="text-xs text-success">
                  {addNotice}
                </p>
              )}
              <Button type="submit" size="sm" disabled={adding}>
                {adding ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {adding ? "Adding…" : "Add guests"}
              </Button>
            </form>

            <div>
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Guest list ({loaded.guests.length})
              </h3>
              {loaded.guests.length === 0 ? (
                <div className="mt-2 rounded-lg border border-dashed py-8 text-center">
                  <p className="text-sm font-medium">No guests invited yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Paste emails above or import a CSV to build your guest list.
                  </p>
                </div>
              ) : (
                <ul className="mt-2 max-h-60 divide-y overflow-y-auto rounded-lg border">
                  {loaded.guests.map((guest) => (
                    <li
                      key={guest.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {guest.email}
                        </p>
                        {guest.admitted && guest.attendeeName && (
                          <p className="truncate text-xs text-muted-foreground">
                            Registered as {guest.attendeeName}
                          </p>
                        )}
                      </div>
                      <Badge variant={guest.admitted ? "success" : "muted"}>
                        {guest.admitted ? "Admitted" : "Invited"}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={removingId === guest.id}
                        aria-label={`Remove ${guest.email}`}
                        onClick={() => void handleRemoveGuest(guest)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
