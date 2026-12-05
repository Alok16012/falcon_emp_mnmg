
import { withAuth } from "next-auth/middleware"
import { NextResponse } from "next/server"
import { homeForUser } from "@/lib/modules"
import { isSessionValid, SESSION_COOKIES } from "@/lib/sessionPolicy"

// Send to /login and drop the session cookie (old or turned-off login)
function logout(req: Request) {
    const res = NextResponse.redirect(new URL("/login", req.url))
    for (const name of SESSION_COOKIES) res.cookies.delete(name)
    return res
}

export default withAuth(
    function middleware(req) {
        const token = req.nextauth.token
        const path = req.nextUrl.pathname
        const valid = isSessionValid(token)

        // Redirect logged-in users away from login page
        if (path === "/login") {
            if (token && valid) {
                return NextResponse.redirect(new URL(homeForUser(token), req.url))
            }
            const res = NextResponse.next()
            if (token) for (const name of SESSION_COOKIES) res.cookies.delete(name)
            return res
        }

        // Require authentication; old / turned-off logins are logged out
        if (!token) {
            return NextResponse.redirect(new URL("/login", req.url))
        }
        if (!valid) return logout(req)

        // Only ADMIN can access /admin/users (user management)
        if (path.startsWith("/admin/users") && token.role !== "ADMIN") {
            return NextResponse.redirect(new URL("/admin", req.url))
        }

        return NextResponse.next()
    },
    {
        callbacks: {
            authorized: ({ token }) => !!token,
        },
        pages: {
            signIn: "/login",
        },
    }
)

export const config = {
    matcher: [
        "/admin/:path*",
        "/employees/:path*",
        "/attendance/:path*",
        "/joinings/:path*",
        "/advances/:path*",
        "/expenses/:path*",
        "/leaves/:path*",
        "/payroll/:path*",
        "/departments/:path*",
        "/profile/:path*",
        "/inquiries/:path*",
        "/stock/:path*",
    ],
}
