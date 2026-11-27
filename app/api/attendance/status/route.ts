/**
 * Set a day's attendance status by hand — e.g. mark a festival (Diwali) as
 * Paid Leave / Holiday so payroll pays it instead of cutting it as absent.
 * Only users with the "attendance_edit" permission (ADMIN always).
 *
 * PUT /api/attendance/status
 * body: { employeeIds: string[] (or employeeId), date: "YYYY-MM-DD", status, remarks? }
 *
 * Punch logs are never touched. A day with no attendance row gets one created
 * (same UTC-midnight date convention as device rows). Setting ABSENT on a row
 * that has no punches removes the row, so the day is a plain "no punch" again.
 */

import { getServerSession } from "next-auth"
import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { authOptions } from "@/lib/auth"
import { canAccessModule } from "@/lib/modules"
import { refreshSavedPayroll } from "@/lib/payrollRefresh"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000
const STATUSES = new Set(["PAID_LEAVE", "HOLIDAY", "PRESENT", "HALF_DAY", "ABSENT"])

export async function PUT(req: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return new NextResponse("Unauthorized", { status: 401 })
        if (!canAccessModule(session.user, "attendance_edit")) {
            return new NextResponse("Forbidden", { status: 403 })
        }

        const body = await req.json().catch(() => ({}))
        const ids: string[] = Array.isArray(body.employeeIds)
            ? body.employeeIds.map(String)
            : body.employeeId ? [String(body.employeeId)] : []
        const date = String(body.date || "")
        const status = String(body.status || "")
        const remarks = body.remarks ? String(body.remarks).slice(0, 300) : null
        if (ids.length === 0 || !DATE_RE.test(date) || !STATUSES.has(status)) {
            return NextResponse.json({ error: "employeeId, date (YYYY-MM-DD) and a valid status are required" }, { status: 400 })
        }

        // The IST day [00:00, 24:00) — matches rows stored at either UTC or IST midnight
        const dayStart = new Date(`${date}T00:00:00+05:30`)
        const dayEnd = new Date(+dayStart + DAY_MS)
        let saved = 0
        for (const employeeId of ids) {
            const existing = await prisma.attendance.findFirst({
                where: { employeeId, date: { gte: dayStart, lt: dayEnd } },
                include: { _count: { select: { punchLogs: true } } },
            })
            if (status === "ABSENT" && existing && existing._count.punchLogs === 0 && !existing.checkIn) {
                await prisma.attendance.delete({ where: { id: existing.id } })
            } else if (existing) {
                await prisma.attendance.update({
                    where: { id: existing.id },
                    data: { status, remarks, markedBy: session.user.id },
                })
            } else if (status !== "ABSENT") {
                const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true } })
                if (!emp) continue
                await prisma.attendance.create({
                    data: { employeeId, date: new Date(`${date}T00:00:00Z`), status, remarks, markedBy: session.user.id, punchCount: 0 },
                })
            }
            // Keep an already-saved / paid payroll for that month in step
            await refreshSavedPayroll(employeeId, date)
            saved++
        }
        return NextResponse.json({ ok: true, saved })
    } catch (err) {
        console.error("[ATTENDANCE_STATUS_PUT]", err)
        return new NextResponse("Internal Error", { status: 500 })
    }
}
