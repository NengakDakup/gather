import { Loader2 } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { Link, Navigate, useNavigate } from "react-router-dom"

import { AuthShell } from "@/components/AuthShell"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError } from "@/lib/api"
import { useSession } from "@/lib/session"
import type { FieldErrors } from "@/lib/types"

export function LoginPage() {
  const { organizer, setOrganizer } = useSession()
  const navigate = useNavigate()

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [fields, setFields] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [hardened, setHardened] = useState(true)

  useEffect(() => {
    api
      .config()
      .then((data) => setHardened(data.hardened))
      .catch(() => {
        // If config fails, assume the hardened build.
      })
  }, [])

  if (organizer) {
    return (
      <Navigate
        to={organizer.role === "organizer" ? "/organizer" : "/account"}
        replace
      />
    )
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setMessage("")
    setFields({})

    const clientErrors: FieldErrors = {}
    if (!email.trim()) clientErrors.email = "Enter your email."
    if (!password) clientErrors.password = "Enter your password."
    if (Object.keys(clientErrors).length > 0) {
      setFields(clientErrors)
      return
    }

    setSubmitting(true)
    try {
      const data = await api.login({ email: email.trim(), password })
      setOrganizer(data.organizer)
      navigate(data.organizer.role === "organizer" ? "/organizer" : "/account", {
        replace: true,
      })
    } catch (cause) {
      if (cause instanceof ApiError) {
        setMessage(cause.message)
        setFields(cause.fields)
      } else {
        setMessage("Something went wrong. Please try again.")
      }
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to see your seats, or manage your events."
      footer={
        <>
          New here?{" "}
          <Link
            to="/signup"
            className="rounded-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(inputEvent) => {
              setEmail(inputEvent.target.value)
              if (fields.email) {
                setFields((current) => {
                  const next = { ...current }
                  delete next.email
                  return next
                })
              }
            }}
            aria-invalid={Boolean(fields.email)}
            aria-describedby={fields.email ? "login-email-error" : undefined}
          />
          {fields.email && (
            <p id="login-email-error" role="alert" className="text-xs text-destructive">
              {fields.email}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link
              to="/forgot-password"
              className="rounded-sm text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(inputEvent) => {
              setPassword(inputEvent.target.value)
              if (fields.password) {
                setFields((current) => {
                  const next = { ...current }
                  delete next.password
                  return next
                })
              }
            }}
            aria-invalid={Boolean(fields.password)}
            aria-describedby={fields.password ? "login-password-error" : undefined}
          />
          {fields.password && (
            <p
              id="login-password-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {fields.password}
            </p>
          )}
        </div>

        {message && (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {hardened ? (
        <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
          You don't need an account to reserve a seat.
        </p>
      ) : (
        <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
          Demo account:{" "}
          <code className="rounded bg-muted px-1 py-0.5">
            organizer@gather.local
          </code>{" "}
          / <code className="rounded bg-muted px-1 py-0.5">organizer</code>
        </p>
      )}
    </AuthShell>
  )
}
