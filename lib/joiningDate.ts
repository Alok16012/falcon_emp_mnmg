/**
 * Fills in an employee's Date of Joining from their first attendance day when
 * it was left blank.
 *
 * Payroll counts days before joining as "not employed". With no joining date,
 * those days count as ABSENT instead, and the "every 5 absences cut 1 Sunday"
 * rule then pays the Sundays BEFORE the person joined and cuts the ones after
 * (e.g. joined 13 Nov → paid 1, 8, 15 Nov instead of 15, 22, 29 Nov).
 *
 * Most new workers are added without a joining date, so this runs whenever an
 * attendance day is created. A joining date someone typed is never changed.
 * Only genuinely new workers are filled in: the first attendance day must be
 * within the last week. Older staff with a blank joining date have device
 * history going back to mid-2026, which is not their joining day.
 */

import prisma from "@/lib/prisma"

const IST_OFFSET_MS = 330 * 60000
const NEW_WORKER_WINDOW_MS = 7 * 86_400_000

export async function ensureJoiningDate(employeeId: string, opts: { anyAge?: boolean } = {}) {
    try {
        const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { dateOfJoining: true } })
        if (!emp || emp.dateOfJoining) return
        const first = await prisma.attendance.findFirst({
            where: { employeeId },
            orderBy: { date: "asc" },
            select: { date: true },
        })
        if (!first) return
        if (!opts.anyAge && +first.date < Date.now() - NEW_WORKER_WINDOW_MS) return
        // Same form as a joining date picked in the portal: UTC midnight of the IST day
        const day = new Date(first.date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)
        await prisma.employee.updateMany({
            where: { id: employeeId, dateOfJoining: null },
            data: { dateOfJoining: new Date(day) },
        })
    } catch (e) {
        console.error("[JOINING_DATE]", e)
    }
}
