import { useEffect } from "react"
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom"

import { Layout } from "@/components/Layout"
import { AccountPage } from "@/pages/AccountPage"
import { CancelPage } from "@/pages/CancelPage"
import { EventDetailPage } from "@/pages/EventDetailPage"
import { EventsPage } from "@/pages/EventsPage"
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage"
import { InboxPage } from "@/pages/InboxPage"
import { LandingPage } from "@/pages/LandingPage"
import { LoginPage } from "@/pages/LoginPage"
import { NotFoundPage } from "@/pages/NotFoundPage"
import { OrganizerPage } from "@/pages/OrganizerPage"
import { PrivateInvitePage } from "@/pages/PrivateInvitePage"
import { SignupPage } from "@/pages/SignupPage"

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Layout>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/invite/:code" element={<PrivateInvitePage />} />
          <Route path="/cancel/:token" element={<CancelPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/organizer" element={<OrganizerPage />} />
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  )
}
