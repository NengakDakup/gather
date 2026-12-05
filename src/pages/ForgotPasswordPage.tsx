import { CheckCircle2, Loader2 } from "lucide-react"
import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"

import { AuthShell } from "@/components/AuthShell"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError } from "@/lib/api"
import type { FieldErrors } from "@/lib/types"

type Step = "request" | "reset" | "done"

export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>("request")
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [digits, setDigits] = useState(6)
  const [sentMessage, setSentMessage] = useState("")
  const [fields, setFields] = useState<FieldErrors>({})
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  function fail(cause: unknown) {
    if (cause instanceof ApiError) {
      setMessage(cause.message)
      setFields(cause.fields)
    } else {
      setMessage("Something went wrong. Please try again.")
    }
  }

  async function requestCode(formEvent?: FormEvent<HTMLFormElement>) {
    formEvent?.preventDefault()
    setMessage("")
    setFields({})
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFields({ email: "Enter a valid email address." })
      return
    }

    setSubmitting(true)
    try {
      const data = await api.forgotPassword(email.trim())
      setDigits(data.digits)
      setSentMessage(data.message)
      setStep("reset")
    } catch (cause) {
      fail(cause)
    } finally {
      setSubmitting(false)
    }
  }

  async function resetPassword(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setMessage("")
    setFields({})

    const clientErrors: FieldErrors = {}
    if (!/^\d+$/.test(code.trim())) clientErrors.code = "Enter the code from your email."
    if (password.length < 8) {
      clientErrors.password = "Password must be at least 8 characters."
    }
    if (Object.keys(clientErrors).length > 0) {
      setFields(clientErrors)
      return
    }

    setSubmitting(true)
    try {
      await api.resetPassword({ email: email.trim(), code: code.trim(), password })
      setStep("done")
    } catch (cause) {
      fail(cause)
    } finally {
      setSubmitting(false)
    }
  }

  const footer = (
    <>
      Remembered it?{" "}
      <Link
        to="/login"
        className="rounded-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Sign in
      </Link>
    </>
  )

  if (step === "done") {
    return (
      <AuthShell
        title="Password updated"
        subtitle="You've been signed out everywhere else."
        footer={footer}
      >
        <Alert variant="success">
          <CheckCircle2 />
          <AlertDescription>
            Your new password is ready. Sign in with it now.
          </AlertDescription>
        </Alert>
        <Button className="mt-4 w-full" onClick={() => navigate("/login")}>
          Continue to sign in
        </Button>
      </AuthShell>
    )
  }

  if (step === "reset") {
    return (
      <AuthShell
        title="Check your email"
        subtitle={`Enter the ${digits}-digit code we sent to ${email.trim()}.`}
        footer={footer}
      >
        <form onSubmit={resetPassword} noValidate className="space-y-4">
          <Alert variant="muted">
            <AlertDescription>{sentMessage}</AlertDescription>
          </Alert>

          <div className="space-y-1.5">
            <Label htmlFor="code">Reset code</Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={digits}
              placeholder={"0".repeat(digits)}
              className="text-center font-mono text-lg tracking-[0.5em]"
              value={code}
              onChange={(inputEvent) => {
                setCode(inputEvent.target.value.replace(/\D/g, ""))
                if (fields.code) {
                  setFields((current) => {
                    const next = { ...current }
                    delete next.code
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fields.code)}
              aria-describedby={fields.code ? "reset-code-error" : undefined}
            />
            {fields.code && (
              <p id="reset-code-error" role="alert" className="text-xs text-destructive">
                {fields.code}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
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
              aria-describedby={
                fields.password ? "reset-password-error" : "reset-password-hint"
              }
            />
            {fields.password ? (
              <p
                id="reset-password-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {fields.password}
              </p>
            ) : (
              <p id="reset-password-hint" className="text-xs text-muted-foreground">
                At least 8 characters.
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
            {submitting ? "Updating…" : "Set new password"}
          </Button>
          <button
            type="button"
            onClick={() => void requestCode()}
            disabled={submitting}
            className="w-full rounded-md py-1 text-center text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Send a new code
          </button>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="We'll email you a short code to set a new one."
      footer={footer}
    >
      <form onSubmit={requestCode} noValidate className="space-y-4">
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
            aria-describedby={fields.email ? "forgot-email-error" : undefined}
          />
          {fields.email && (
            <p id="forgot-email-error" role="alert" className="text-xs text-destructive">
              {fields.email}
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
          {submitting ? "Sending…" : "Send reset code"}
        </Button>
      </form>
    </AuthShell>
  )
}
