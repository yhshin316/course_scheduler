import { useEffect, useRef, useState } from 'react'
import { loginWithGoogle } from '../services/authService.js'
import './LoginPage.css'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
const GOOGLE_BUTTON_OPTIONS = {
  theme: 'filled_blue',
  size: 'large',
  shape: 'pill',
  text: 'continue_with',
  width: 320,
  logo_alignment: 'left',
}
const GOOGLE_LOAD_TIMEOUT_MS = 10_000
const GOOGLE_POLL_INTERVAL_MS = 150

function getSignInErrorMessage(error) {
  return error instanceof Error && error.message
    ? error.message
    : 'Sign-in failed. Please try again.'
}

export default function LoginPage({ onAuthenticated }) {
  const googleFallbackRef = useRef(null)
  const [status, setStatus] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isGoogleReady, setIsGoogleReady] = useState(false)
  const [showGoogleFallback, setShowGoogleFallback] = useState(false)

  useEffect(() => {
    let isMounted = true
    let pollIntervalId
    let loadTimeoutId

    async function handleGoogleCredential({ credential }) {
      setIsLoading(true)
      setStatus('Verifying your Google account…')

      try {
        const session = await loginWithGoogle(credential)
        if (isMounted) onAuthenticated(session)
      } catch (error) {
        if (isMounted) setStatus(getSignInErrorMessage(error))
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    function mountGoogleButton() {
      const googleIdentity = window.google?.accounts?.id

      if (!isMounted || !googleIdentity) return false

      if (!GOOGLE_CLIENT_ID) {
        setStatus('Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID.')
        return true
      }

      googleIdentity.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredential,
      })
      setIsGoogleReady(true)
      return true
    }

    if (!mountGoogleButton()) {
      pollIntervalId = window.setInterval(() => {
        if (mountGoogleButton()) window.clearInterval(pollIntervalId)
      }, GOOGLE_POLL_INTERVAL_MS)

      loadTimeoutId = window.setTimeout(() => {
        window.clearInterval(pollIntervalId)
        if (isMounted && !window.google) {
          setStatus('Google sign-in could not load. Check your connection and retry.')
        }
      }, GOOGLE_LOAD_TIMEOUT_MS)
    }

    return () => {
      isMounted = false
      window.clearInterval(pollIntervalId)
      window.clearTimeout(loadTimeoutId)
    }
  }, [onAuthenticated])

  useEffect(() => {
    const googleIdentity = window.google?.accounts?.id
    if (!showGoogleFallback || !isGoogleReady || !googleIdentity || !googleFallbackRef.current) return

    googleFallbackRef.current.replaceChildren()
    googleIdentity.renderButton(googleFallbackRef.current, GOOGLE_BUTTON_OPTIONS)
  }, [isGoogleReady, showGoogleFallback])

  function handleGoogleSignIn() {
    const googleIdentity = window.google?.accounts?.id
    if (!isGoogleReady || !googleIdentity) {
      setStatus('Google sign-in is still loading. Please try again in a moment.')
      return
    }

    setStatus('Opening Google sign-in…')
    googleIdentity.prompt((notification) => {
      if (!notification.isNotDisplayed() && !notification.isSkippedMoment()) return
      setStatus('Use the Google sign-in option below to continue.')
      setShowGoogleFallback(true)
    })
  }

  return (
    <main className="login-page" aria-labelledby="login-title">
      <div className="login-shell">
        <section className="login-story" aria-label="ScheduleSpark overview">
          <div className="login-brand-lockup">
            <img
              className="login-ualbany-logo"
              src="https://www.albany.edu/sites/default/files/UAlbany_Minerva_Informal_Left_PurpleBlack.png"
              alt="University at Albany"
            />
            <span className="login-brand-divider" aria-hidden="true" />
            <img
              className="login-schedulespark-logo"
              src="/schedulespark-logo.svg"
              alt="ScheduleSpark"
            />
          </div>

          <p className="login-eyebrow">UNIVERSITY AT ALBANY</p>
          <h2>
            Plan with
            <br />
            <em>purpose.</em>
          </h2>
          <p className="login-story-copy">
            Bring courses, people, and spaces together in a schedule that works for everyone.
          </p>
          <div className="login-story-note">
            <span aria-hidden="true">✦</span>
            <span>One calm place to plan the semester ahead.</span>
          </div>
        </section>

        <section className="login-card" aria-labelledby="login-title">
          <div className="login-card-mark" aria-hidden="true">S</div>
          <p className="login-eyebrow">YOUR WORKSPACE AWAITS</p>
          <h1 id="login-title">Sign in to continue</h1>
          <p className="login-copy">
            Use your Google account to access your ScheduleSpark workspace.
          </p>
          <button
            className={`google-signin-trigger${isLoading ? ' is-loading' : ''}`}
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoading}
          >
            <svg aria-hidden="true" viewBox="0 0 48 48" focusable="false">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.47-4.73 7.16l7.62 5.91c4.45-4.11 7.15-10.16 7.15-17.54Z" />
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.91l-7.62-5.91c-2.12 1.42-4.84 2.27-8.28 2.27-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
            </svg>
            <span>Continue with Google</span>
          </button>
          {showGoogleFallback && <div className="google-signin-fallback" ref={googleFallbackRef} />}
          {isLoading && (
            <span className="login-spinner" role="status">
              Verifying your account…
            </span>
          )}
          <p className="login-status" role="status" aria-live="polite">
            {status}
          </p>
          <p className="login-secure">
            <span aria-hidden="true">●</span> Secure sign-in with Google
          </p>
        </section>
      </div>

      <p className="login-footer">
        ScheduleSpark <span>·</span> Academic planning, in sync.
      </p>
    </main>
  )
}
