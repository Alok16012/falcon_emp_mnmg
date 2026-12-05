/**
 * Which login sessions are still accepted. Edge-safe (no DB) — used by the
 * middleware and by the NextAuth jwt callback.
 *
 * SESSIONS_VALID_FROM: every login made before this moment is logged out
 * (web and the Android app, which opens the same site). To log everyone out
 * again later, move this to the current time and deploy.
 */
export const SESSIONS_VALID_FROM = Date.parse("2026-12-05T18:31:00+05:30")

/** Session cookie names NextAuth uses (http and https). */
export const SESSION_COOKIES = ["next-auth.session-token", "__Secure-next-auth.session-token"]

export function isSessionValid(token: { loginAt?: unknown; isActive?: unknown } | null | undefined): boolean {
    if (!token) return false
    const loginAt = Number(token.loginAt)
    if (!Number.isFinite(loginAt) || loginAt < SESSIONS_VALID_FROM) return false
    return token.isActive !== false
}
