import {
  CheckCircle2,
  Code2,
  ExternalLink,
  Loader2,
  Palette,
  ShieldCheck,
  Sparkles,
  Workflow,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"

import { HACKATHON_BRIEFS, TEAM_ORDER } from "@shared/briefs"
import type { BriefLink } from "@shared/types"

import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { ApiError } from "@/lib/api"
import { useParticipant } from "@/lib/participant"
import type { TeamId } from "@/lib/types"

const TEAM_ICONS: Record<TeamId, LucideIcon> = {
  devs: Code2,
  security: ShieldCheck,
  automation: Workflow,
  creatives: Palette,
}

function LinkChips({ links }: { links?: BriefLink[] }) {
  if (!links || links.length === 0) return null

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {links.map((link) => (
        <a
          key={`${link.label}-${link.href}`}
          href={link.href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {link.label}
          <ExternalLink className="h-3 w-3" />
        </a>
      ))}
    </div>
  )
}

export function TeamBriefDialog() {
  const {
    participant,
    counts,
    open,
    requestedTeam,
    setOpen,
    save,
  } = useParticipant()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState("")
  const [team, setTeam] = useState<TeamId | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const targetTeam = requestedTeam ?? participant?.team ?? null
    setName(participant?.name ?? "")
    setTeam(targetTeam)
    setEditing(
      !participant ||
        (requestedTeam !== null && requestedTeam !== participant.team),
    )
    setError("")
  }, [open, participant, requestedTeam])

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setError("")

    if (name.trim().length < 2) {
      setError("Enter your name (at least 2 characters).")
      return
    }
    if (!team) {
      setError("Choose the team you are on.")
      return
    }

    setSaving(true)
    try {
      await save(name.trim(), team)
      setEditing(false)
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Couldn't save your brief. Please try again.",
      )
    } finally {
      setSaving(false)
    }
  }

  const brief = participant ? HACKATHON_BRIEFS[participant.team] : null
  const Icon = brief ? TEAM_ICONS[brief.id] : Sparkles

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            {brief && participant && !editing
              ? "Your hackathon brief"
              : participant
                ? "Update your team"
                : "Get your team brief"}
          </DialogTitle>
          <DialogDescription>
            {brief && participant && !editing
              ? "Your brief stays available from the Team brief button."
              : participant
                ? "Change your name or switch teams. Your saved brief updates immediately."
                : "Tell us who you are and which team you're on. We'll show you the brief you were contracted for."}
          </DialogDescription>
        </DialogHeader>

        {brief && participant && !editing ? (
          <div className="space-y-6">
            <div
              className="rounded-xl border p-4"
              style={{ backgroundColor: brief.tint, borderColor: brief.color }}
            >
              <div className="flex items-start gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: brief.color }}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] opacity-70">
                    You're on the {brief.name} team
                  </p>
                  <p className="mt-0.5 truncate text-base font-semibold">
                    {participant.name}
                  </p>
                  <p className="mt-1 text-sm opacity-80">{brief.tagline}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 bg-background/60"
                  onClick={() => setEditing(true)}
                >
                  Switch team
                </Button>
              </div>
            </div>

            <p className="text-sm leading-7 text-muted-foreground">
              {brief.mission}
            </p>

            <section>
              <h3 className="text-sm font-semibold tracking-tight">
                What you'll deliver
              </h3>
              <div className="mt-3 space-y-3">
                {brief.deliverables.map((item, index) => (
                  <div
                    key={item.title}
                    className="rounded-lg border bg-card p-4"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                        style={{ backgroundColor: brief.color }}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{item.title}</p>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">
                          {item.detail}
                        </p>
                        <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-muted-foreground">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                          <span>
                            <span className="font-medium text-foreground">
                              Done means:
                            </span>{" "}
                            {item.acceptance}
                          </span>
                        </p>
                        <LinkChips links={item.links} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="grid gap-5 sm:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold tracking-tight">
                  Rules of engagement
                </h3>
                <ul className="mt-3 space-y-2">
                  {brief.rules.map((rule) => (
                    <li
                      key={rule}
                      className="flex gap-2 text-sm leading-6 text-muted-foreground"
                    >
                      <span
                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: brief.color }}
                      />
                      {rule}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-sm font-semibold tracking-tight">
                  How you'll be judged
                </h3>
                <ul className="mt-3 space-y-2">
                  {brief.judged.map((item) => (
                    <li
                      key={item}
                      className="flex gap-2 text-sm leading-6 text-muted-foreground"
                    >
                      <CheckCircle2 className="mt-1 h-3.5 w-3.5 shrink-0 text-success" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold tracking-tight">FAQ</h3>
              <div className="mt-3 space-y-2">
                <div className="rounded-lg border bg-card p-4">
                  <p className="text-sm font-medium">Tools for this brief</p>
                  <LinkChips links={brief.tools} />
                </div>
                {brief.faqs.map((faq) => (
                  <details
                    key={faq.question}
                    className="rounded-lg border bg-card p-4"
                  >
                    <summary className="cursor-pointer rounded-sm text-sm font-medium marker:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      {faq.question}
                    </summary>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {faq.answer}
                    </p>
                    <LinkChips links={faq.links} />
                  </details>
                ))}
              </div>
            </section>

            {counts && counts.total > 0 && (
              <section className="rounded-xl border bg-muted/30 p-4">
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  Teams so far · {counts.total} brief
                  {counts.total === 1 ? "" : "s"} claimed
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {TEAM_ORDER.map((teamId) => {
                    const item = HACKATHON_BRIEFS[teamId]
                    return (
                      <span
                        key={teamId}
                        className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                        <span className="font-medium">
                          {counts.teams[teamId] ?? 0}
                        </span>
                      </span>
                    )
                  })}
                </div>
              </section>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="participant-name">Your name</Label>
              <Input
                id="participant-name"
                autoComplete="name"
                placeholder="Jordan Lee"
                value={name}
                onChange={(inputEvent) => setName(inputEvent.target.value)}
                aria-invalid={Boolean(error) && name.trim().length < 2}
                aria-describedby={error ? "team-brief-error" : undefined}
              />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Your team</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {TEAM_ORDER.map((teamId) => {
                  const item = HACKATHON_BRIEFS[teamId]
                  const TeamIcon = TEAM_ICONS[teamId]
                  const selected = team === teamId
                  return (
                    <button
                      key={teamId}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setTeam(teamId)}
                      className="flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      style={{
                        borderColor: selected ? item.color : undefined,
                        backgroundColor: selected ? item.tint : undefined,
                      }}
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white"
                        style={{ backgroundColor: item.color }}
                      >
                        <TeamIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">
                          {item.name}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                          {item.tagline}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {error && (
              <Alert id="team-brief-error" variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <p className="text-xs leading-5 text-muted-foreground">
                Saved in this browser, so you can reopen your brief any time.
              </p>
              <div className="flex gap-2">
                {participant && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setEditing(false)}
                  >
                    Cancel
                  </Button>
                )}
                <Button type="submit" disabled={saving}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? "Saving…" : "Show my brief"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
