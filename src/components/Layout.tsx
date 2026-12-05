import { FileText } from "lucide-react"
import type { ReactNode } from "react"
import { Link, NavLink } from "react-router-dom"

import { HACKATHON_BRIEFS } from "@shared/briefs"

import { TeamBriefDialog } from "@/components/TeamBriefDialog"
import { Button } from "@/components/ui/button"
import { initials } from "@/lib/format"
import { useParticipant } from "@/lib/participant"
import { useSession } from "@/lib/session"
import { cn } from "@/lib/utils"

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex h-6 w-6 items-center justify-center rounded-[6px] bg-primary",
        className,
      )}
    >
      <span className="h-2 w-2 rounded-full bg-primary-foreground" />
      <span className="absolute bottom-1 right-1 h-1 w-1 rounded-full bg-primary-foreground/60" />
    </span>
  )
}

function BriefButton() {
  const { participant, openBrief } = useParticipant()
  const brief = participant ? HACKATHON_BRIEFS[participant.team] : null

  return (
    <button
      type="button"
      onClick={() => openBrief()}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-transparent px-1.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-1.5 sm:px-2.5 sm:text-sm"
    >
      {brief ? (
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: brief.color }}
        />
      ) : (
        <FileText className="h-3.5 w-3.5" />
      )}
      <span className="hidden sm:inline">
        {brief ? `My brief · ${brief.name}` : "Team brief"}
      </span>
      <span className="sm:hidden">{brief ? "My brief" : "Brief"}</span>
    </button>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { organizer, loading } = useSession()

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-5">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-2"
          >
            <BrandMark />
            <span className="text-[15px] font-semibold tracking-tight">Gather</span>
          </Link>

          <nav
            aria-label="Main"
            className="flex min-w-0 items-center gap-0.5 sm:gap-1"
          >
            <NavLink
              to="/events"
              className={({ isActive }) =>
                cn(
                  "whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
                  isActive
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              Events
            </NavLink>

            <BriefButton />

            {loading ? (
              <span
                aria-hidden="true"
                className="ml-1 h-8 w-20 animate-pulse rounded-md bg-muted"
              />
            ) : organizer ? (
              <NavLink
                to={organizer.role === "organizer" ? "/organizer" : "/account"}
                className={({ isActive }) =>
                  cn(
                    "ml-0.5 flex items-center gap-2 rounded-md border px-1.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-1 sm:px-2.5",
                    isActive
                      ? "border-foreground/20 bg-secondary text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )
                }
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                  {initials(organizer.name)}
                </span>
                <span className="hidden sm:inline">
                  {organizer.role === "organizer" ? "Dashboard" : "My account"}
                </span>
              </NavLink>
            ) : (
              <>
                <NavLink
                  to="/login"
                  className={({ isActive }) =>
                    cn(
                      "whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
                      isActive
                        ? "font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )
                  }
                >
                  Sign in
                </NavLink>
                <Button asChild size="sm" className="ml-0.5 h-8 px-2.5 text-xs sm:ml-1 sm:px-3 sm:text-sm">
                  <Link to="/signup">
                    <span className="hidden sm:inline">Get started</span>
                    <span className="sm:hidden">Join</span>
                  </Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:py-14"
      >
        {children}
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-5 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Gather — built for the AIMeetAbuja hackathon.</span>
          <span>
            Cloudflare Workers · D1 · React ·{" "}
            <Link
              to="/inbox"
              className="rounded-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Lab inbox
            </Link>
          </span>
        </div>
      </footer>

      <TeamBriefDialog />
    </div>
  )
}
