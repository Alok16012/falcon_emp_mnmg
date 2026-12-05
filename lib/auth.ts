
import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import prisma from "@/lib/prisma"
import bcrypt from "bcryptjs"
import { Role } from "@prisma/client"
import { modulesForRole } from "@/lib/modules"
import { isSessionValid } from "@/lib/sessionPolicy"

export const authOptions: NextAuthOptions = {
    session: {
        strategy: "jwt",
    },
    pages: {
        signIn: "/login",
    },
    providers: [
        CredentialsProvider({
            name: "credentials",
            credentials: {
                email: { label: "Email", type: "email" },
                password: { label: "Password", type: "password" },
            },
            async authorize(credentials) {
                console.log("Authorize attempt for:", credentials?.email)

                if (!credentials?.email || !credentials?.password) {
                    console.log("Missing email or password")
                    throw new Error("Invalid credentials")
                }

                try {
                    // Phone keyboards often capitalise the first letter or add a
                    // trailing space — match the email case-insensitively.
                    const user = await prisma.user.findFirst({
                        where: {
                            email: { equals: credentials.email.trim(), mode: "insensitive" },
                        },
                    })

                    if (!user) {
                        console.log("User not found in database:", credentials.email)
                        throw new Error("Invalid credentials")
                    }

                    if (!user.password) {
                        console.log("User has no password set:", credentials.email)
                        throw new Error("Invalid credentials")
                    }

                    const isCorrectPassword = await bcrypt.compare(
                        credentials.password,
                        user.password
                    )

                    if (!isCorrectPassword) {
                        console.log("Password comparison failed for:", credentials.email)
                        throw new Error("Invalid credentials")
                    }

                    if (!user.isActive) {
                        console.log("User account is inactive:", credentials.email)
                        throw new Error("Account is inactive")
                    }

                    console.log("Login successful for:", credentials.email)
                    return {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        role: user.role,
                    }
                } catch (error) {
                    console.error("Auth error details:", error)
                    throw error
                }
            },
        }),
    ],
    callbacks: {
        async jwt({ token, user }) {
            if (user) {
                token.id = user.id
                token.role = user.role
                token.loginAt = Date.now()
            }
            // Always re-fetch role from DB so role changes take effect immediately
            // (without needing re-login)
            if (token.id) {
                try {
                    const dbUser = await prisma.user.findUnique({
                        where: { id: token.id as string },
                        select: { role: true, isActive: true },
                    })
                    if (dbUser) {
                        token.role = dbUser.role
                        token.isActive = dbUser.isActive
                    } else {
                        token.isActive = false // user deleted
                    }
                } catch { /* ignore DB errors */ }
            }
            // Old logins (before SESSIONS_VALID_FROM) and turned-off / deleted
            // users are logged out: throwing makes NextAuth clear the cookie
            // and getServerSession return null.
            if (!isSessionValid(token)) throw new Error("Session expired — please log in again")
            // Resolve which app modules this role can access (ADMIN → all).
            // Re-fetched every time so permission changes apply without re-login.
            try {
                const role = String(token.role || "")
                const perm = role && role !== "ADMIN"
                    ? await prisma.rolePermission.findUnique({ where: { role }, select: { modules: true } })
                    : null
                token.modules = modulesForRole(role, perm?.modules)
            } catch { /* ignore DB errors */ }
            return token
        },
        async session({ session, token }) {
            if (token) {
                session.user.id = token.id
                session.user.role = token.role as Role
                session.user.modules = (token.modules as string[]) || []
            }
            return session
        },
    },
}
