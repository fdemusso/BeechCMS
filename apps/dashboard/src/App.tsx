// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { lazy, Suspense, useEffect } from "react"
import { createBrowserRouter, RouterProvider, Navigate, Outlet, useLocation, useNavigate, type LoaderFunction } from "react-router-dom"
import { LoginForm } from "@/features/auth"
import { AuthProvider } from "@/components/auth-provider"
import { useAuth } from "@/lib/auth-context"
import { ContentListPage } from "@/pages/content-list"
import {
  AnalyticsPage,
  ContentTrashPage,
  DraftsListPage,
  ImportJobDetailPage,
  MediaLibraryPage,
  ScheduledPage,
  SchemaPage,
  TestFieldsPage,
  WidgetLabPage,
} from "@/pages/lazy-pages"
import { prefetchRoute } from "@/pages/route-prefetch"
import { RoutePrefetchProvider } from "@/features/navigation"
import { ErrorPage } from "@/pages/error-page"
import { ForgotPasswordPage } from "@/pages/forgot-password/ForgotPasswordPage"
import { ResetPasswordPage } from "@/pages/reset-password/ResetPasswordPage"
import { AcceptInvitePage } from "@/pages/accept-invite/AcceptInvitePage"
import { SetupPage } from "@/pages/setup/SetupPage"
import { DashboardPage } from "@/features/dashboard"
import { AccountLanguageRecorder, ConfirmEmailPage, SettingsDialogHost, SettingsRedirect } from "@/features/settings"
import { AppCommandPalette } from "./pages/app-command-palette"
import { FieldsProvider } from "@/components/fields/context"
import type { MediaPickerProps } from "@/components/fields/types"
import { useLocaleConfig, usePermissions, useSchema } from "@/features/shared"
import { contentApi } from "@/features/content-management/api/content.api"
import { CONTENT_QUERY_KEYS } from "@/features/content-management/consts/content.keys"
import { EntryEditorDialog } from "@/features/entry-editor"
import { RichtextEditor } from "@/features/richtext-editor"
import { ConsentPage } from "@/features/oauth-consent"
import "./App.css"

const LazyMediaPickerDialog = lazy(() =>
  import("@/features/media-library").then((module) => ({ default: module.MediaPickerDialog }))
)

/** Loads the library picker on first use, so the library stays out of the entry chunk. */
function MediaPicker(props: MediaPickerProps) {
  return (
    <Suspense fallback={null}>
      <LazyMediaPickerDialog {...props} />
    </Suspense>
  )
}

function useCanBrowseMedia(): boolean {
  return usePermissions().canGlobally("media:read")
}

/**
 * Concrete implementation of {@link FieldsContextType} serving as the dependency
 * injection composition root for all custom fields in the dashboard application.
 */
const fieldsConfig = {
  useSchema,
  useLocaleConfig,
  useCanBrowseMedia,
  fetchById: (slug: string, id: string) => contentApi.fetchById(slug, id),
  searchRelations: (slug: string, params: { search?: string; limit?: number }) =>
    contentApi.fetchList(slug, { ...params, page: 1 }).then((response) => response.items),
  queryKeys: {
    detail: CONTENT_QUERY_KEYS.detail,
    lists: CONTENT_QUERY_KEYS.lists,
  },
  components: { EntryEditorDialog, RichtextEditor, MediaPicker },
}

function SplashScreen() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  )
}

function LoginPage() {
  // Setup detection now lives in AuthProvider (RootLayout below redirects
  // globally, regardless of route) so it also catches a reset/restore that
  // happens while the user is sitting on a different page than /login.
  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8 lg:p-10 xl:p-12">
      <div className="w-full max-w-sm sm:max-w-md md:max-w-2xl lg:max-w-4xl xl:max-w-6xl 2xl:max-w-7xl">
        <LoginForm />
      </div>
    </div>
  )
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <SplashScreen />
  if (status === 'unauthenticated') {
    // Deep links (notably /oauth/consent, whose query string IS the OAuth
    // authorization request) must survive the login bounce.
    const returnTo = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />
  }
  return <>{children}</>
}

// /setup must be unreachable once an admin already exists — leaving it open
// lets anyone unauthenticated see the wizard (and the env flags GET /auth/setup
// returns) after install. needsSetup === null means "not checked yet" (fresh
// load), so only block once the check has confirmed false.
function SetupRoute({ children }: { children: React.ReactNode }) {
  const { needsSetup } = useAuth()
  if (needsSetup === false) return <Navigate to="/login" replace />
  return <>{children}</>
}

function RootLayout() {
  // react-router's basename joining drops the trailing slash for the root
  // route ("/admin" instead of "/admin/"). Query-string updates (e.g. the
  // dashboard's ?page= tabs) then append directly to "/admin", producing
  // "/admin?page=..." which trips Vite's/Workers Assets' strict base-URL
  // check on reload. Normalize once on mount via the raw browser URL —
  // react-router's own navigate() would re-create the same href.
  useEffect(() => {
    if (window.location.pathname === "/admin") {
      window.history.replaceState(null, "", `/admin/${window.location.search}${window.location.hash}`)
    }
  }, [])

  const { needsSetup, status } = useAuth()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()

  // A cold load or reload has no session token while the route loader runs, so it skipped the data: start it the
  // moment the session is known, in parallel, instead of leaving it to the chain of page-level queries.
  useEffect(() => {
    if (status === "authenticated") prefetchRoute(pathname + search)
  }, [status, pathname, search])

  // Global integrity gate: if a DB reset/restore wipes the admin user while
  // this tab is open (db:reset:local, session revoke, etc.), force everyone
  // to /setup regardless of which route or auth state they were sitting on.
  useEffect(() => {
    if (needsSetup && pathname !== '/setup') {
      void navigate('/setup', { replace: true })
    }
  }, [needsSetup, pathname, navigate])

  if (needsSetup && pathname !== '/setup') return <SplashScreen />
  return (
    <RoutePrefetchProvider prefetch={prefetchRoute}>
      {/* No session on /setup: the palette's schema and me queries would 401 and hard-redirect to /login. */}
      {pathname !== '/setup' && <AppCommandPalette />}
      <SettingsDialogHost />
      {status === "authenticated" && <AccountLanguageRecorder />}
      <Suspense fallback={<SplashScreen />}>
        <Outlet />
      </Suspense>
    </RoutePrefetchProvider>
  )
}

const ROUTER_BASENAME = "/admin"

// Runs when a navigation starts, before the page renders: the page's code and first requests start downloading
// while it is still rendering. Fire and forget, it never delays the navigation.
const prefetchLoader: LoaderFunction = ({ request }) => {
  const { pathname, search } = new URL(request.url)
  prefetchRoute((pathname.startsWith(ROUTER_BASENAME) ? pathname.slice(ROUTER_BASENAME.length) || "/" : pathname) + search)
  return null
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      {
        path: "/login",
        element: <LoginPage />,
      },
      {
        path: "/setup",
        element: (
          <SetupRoute>
            <SetupPage />
          </SetupRoute>
        ),
      },
      {
        path: "/forgot-password",
        element: <ForgotPasswordPage />,
      },
      {
        path: "/reset-password",
        element: <ResetPasswordPage />,
      },
      {
        path: "/accept-invite",
        element: <AcceptInvitePage />,
      },
      {
        path: "/",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/schema",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <SchemaPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/analytics",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <AnalyticsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/media-library",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <MediaLibraryPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/drafts",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <DraftsListPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/scheduled",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <ScheduledPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/import-jobs/:jobId",
        element: (
          <ProtectedRoute>
            <ImportJobDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/:slug/create",
        element: (
          <ProtectedRoute>
            <ContentListPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/:slug/entry-templates/:templateId",
        element: (
          <ProtectedRoute>
            <ContentListPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/:slug/trash",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <ContentTrashPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/:slug/:id",
        element: (
          <ProtectedRoute>
            <ContentListPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/content/:slug",
        loader: prefetchLoader,
        element: (
          <ProtectedRoute>
            <ContentListPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/settings",
        element: (
          <ProtectedRoute>
            <SettingsRedirect />
          </ProtectedRoute>
        ),
      },
      {
        path: "/confirm-email",
        element: (
          <ProtectedRoute>
            <ConfirmEmailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/oauth/consent",
        element: (
          <ProtectedRoute>
            <ConsentPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/test-fields",
        element: (
          <ProtectedRoute>
            <TestFieldsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: "/widget-lab",
        element: (
          <ProtectedRoute>
            <WidgetLabPage />
          </ProtectedRoute>
        ),
      },
    ],
  },
], { basename: ROUTER_BASENAME })

/**
 * The root Application component.
 * Configures the Authentication Context Provider, the Fields Context Provider
 * (passing the injected composition root), and renders the React Router Provider.
 *
 * @returns The bootstrap React element for the application.
 */
function App() {
  return (
    <AuthProvider>
      <FieldsProvider value={fieldsConfig}>
        <RouterProvider router={router} />
      </FieldsProvider>
    </AuthProvider>
  )
}

export default App
