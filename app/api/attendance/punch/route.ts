/**
 * Manually set a day's Punch IN / OUT (for workers who forgot to punch).
 * Only users with the "attendance_edit" permission (ADMIN always).
 *
 * PUT /api/attendance/punch
 * body: { employeeId, date: "YYYY-MM-DD", checkIn: "HH:MM" | "", checkOut: "HH:MM" | "" }
 *
 * Times are IST. Device punches are never touched: the manual time is saved as
 * a MANUAL_IN / MANUAL_OUT punch log that overrides that side (lib/punchTimes).
 * An empty time removes the manual punch, so the device time shows again.
 */

import { getServerSession } from "next-auth"
import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { authOptions } from "@/lib/auth"
import { canAccessModule } from "@/lib/modules"
import { MANUAL_IN, MANUAL_OUT, resolveInOut, spanHours } from "@/lib/punchTimes"
import { refreshSavedPayroll } from "@/lib/payrollRefresh"
import { ensureJoiningDate } from "@/lib/joiningDate"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY_MS = 86_400_000

// "YYYY-MM-DD" + "HH:MM" in IST → instant
const istInstant = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`)

export async function PUT(req: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return new NextResponse("Unauthorized", { status: 401 })
        if (!canAccessModule(session.user, "attendance_edit")) {
            return new NextResponse("Forbidden", { status: 403 })
        }

        const body = await req.json().catch(() => ({}))
        const employeeId = String(body.employeeId || "")
        const date = String(body.date || "")
        const inStr = String(body.checkIn || "")
        const outStr = String(body.checkOut || "")
        if (!employeeId || !DATE_RE.test(date)) {
            return NextResponse.json({ error: "employeeId and date (YYYY-MM-DD) required" }, { status: 400 })
        }
        if ((inStr && !TIME_RE.test(inStr)) || (outStr && !TIME_RE.test(outStr))) {
            return NextResponse.json({ error: "Time must be HH:MM" }, { status: 400 })
        }

        const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true } })
        if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 })

        const manualIn = inStr ? istInstant(date, inStr) : null
        let manualOut = outStr ? istInstant(date, outStr) : null
        if (manualIn && manualOut && +manualOut <= +manualIn) manualOut = new Date(+manualOut + DAY_MS) // overnight shift

        // The IST day [00:00, 24:00) — matches rows stored at either UTC or IST midnight
        const dayStart = istInstant(date, "00:00")
        const dayEnd = new Date(+dayStart + DAY_MS)
        let attendance = await prisma.attendance.findFirst({
            where: { employeeId, date: { gte: dayStart, lt: dayEnd } },
        })
        if (!attendance) {
            if (!manualIn && !manualOut) return NextResponse.json({ ok: true, unchanged: true })
            // Same date convention as device rows (UTC midnight of the day)
            attendance = await prisma.attendance.create({
                data: { employeeId, date: new Date(`${date}T00:00:00Z`), status: "PRESENT", punchCount: 0 },
            })
            await ensureJoiningDate(employeeId)
        }

        await prisma.punchLog.deleteMany({
            where: { attendanceId: attendance.id, punchType: { in: [MANUAL_IN, MANUAL_OUT] } },
        })
        const manual = [
            manualIn && { punchType: MANUAL_IN, punchTime: manualIn },
            manualOut && { punchType: MANUAL_OUT, punchTime: manualOut },
        ].filter((p): p is { punchType: string; punchTime: Date } => !!p)
        let punchNumber = attendance.punchCount ?? 0
        for (const p of manual) {
            await prisma.punchLog.create({
                data: { employeeId, attendanceId: attendance.id, punchNumber: ++punchNumber, ...p },
            })
        }

        const logs = await prisma.punchLog.findMany({
            where: { attendanceId: attendance.id },
            select: { punchType: true, punchTime: true },
        })
        const { in: checkIn, out: checkOut } = resolveInOut(logs)
        const fmt = (d: Date | null) => d
            ? d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true })
            : "—"
        const who = session.user.name || session.user.email || "user"

        const updated = await prisma.attendance.update({
            where: { id: attendance.id },
            data: {
                checkIn,
                checkOut,
                workingHrs: spanHours(checkIn, checkOut),
                punchCount: logs.length,
                ...(checkIn ? { status: "PRESENT" } : {}),
                markedBy: session.user.id,
                remarks: manual.length
                    ? `Manual punch by ${who}: IN ${manualIn ? fmt(manualIn) : "device"}, OUT ${manualOut ? fmt(manualOut) : "device"}`
                    : attendance.remarks?.startsWith("Manual punch") ? null : attendance.remarks,
            },
        })
        // If this month's payroll was already saved / paid, bring its figures
        // (and next month's carry-forward) in line with the corrected day.
        await refreshSavedPayroll(employeeId, date)
        return NextResponse.json({ ok: true, attendance: updated })
    } catch (err) {
        console.error("[ATTENDANCE_PUNCH_PUT]", err)
        return new NextResponse("Internal Error", { status: 500 })
    }
}
