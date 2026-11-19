/**
 * Keeps a saved (DRAFT / PAID) hourly payroll in step with attendance.
 *
 * A month is often marked PAID and THEN a missed punch is fixed for a day in
 * that month. Without a refresh the saved netSalary stays at the old figure, so
 * next month's carry-forward (netSalary − paidAmount) is wrong — e.g. the page
 * showed "₹3,969 carried to next month" but next month only got ₹69.
 *
 * refreshSavedPayroll recomputes the saved month with the same lib the Payroll
 * page uses. Status, paidAmount, paidAt and the advance actually cut are kept;
 * only the computed figures change. The following month is refreshed too when
 * it is already saved, since its carry-forward depends on this one.
 */

import prisma from "@/lib/prisma"
import { calcHourlyPayroll, monthPeriod, SALARY_BASE_DAYS, type HourlyPayResult } from "@/lib/hourly-payroll"

const r2 = (n: number) => Math.round(n * 100) / 100

/** Balance left over from last month: only when it was marked PAID for a different amount. */
export function carryForwardOf(prev?: { status: string; netSalary: number; paidAmount: number | null } | null) {
    if (!prev || prev.status !== "PAID" || prev.paidAmount == null) return 0
    return r2(prev.netSalary - prev.paidAmount)
}

/** The computed columns of a Payroll row (everything but status / paid fields). */
export function payrollFields(calc: HourlyPayResult, paidAmount: number | null) {
    return {
        basicFull: calc.monthlySalary,                    // full 30-day salary before cuts
        basicSalary: calc.workPay,                        // Mon–Sat hours × hourly rate
        allowances: calc.freeSundayPay,                   // free (paid) Sundays
        overtimePay: r2(calc.sundayPay + calc.otPay),     // Sunday double pay + manual OT
        lwpDays: calc.absentDays + calc.unpaidSundays,    // days cut
        hra: 0, pfEmployee: 0, pfEmployer: 0, esiEmployee: 0, esiEmployer: 0, tds: 0,
        grossSalary: calc.gross,
        advance: calc.advance,
        otherDeductions: 0,
        totalDeductions: calc.advance,
        netSalary: calc.net,
        paidAmount,
        workingDays: SALARY_BASE_DAYS,
        presentDays: calc.daysWorked,
        overtimeHrs: r2(calc.sundayHours + calc.otHrs),
        overtimeRate: calc.hourlyRate,
        remarks:
            `Hourly ₹${calc.hourlyRate} (₹${calc.monthlySalary} ÷ 30 ÷ ${calc.shiftHours}h) · ` +
            `${calc.daysWorked} days / ${calc.workHours}h (−${calc.lateEarlyHrs}h late/early) · ` +
            `Absent ${calc.absentDays} · Unpaid Sundays ${calc.unpaidSundays} · ` +
            `Sunday worked ${calc.sundaysWorked} (${calc.sundayHours}h ×2) · Free Sundays ${calc.freeSundays}` +
            (calc.carryForward ? ` · Carry fwd ₹${calc.carryForward}` : "") +
            (paidAmount != null && paidAmount !== calc.net ? ` · Paid ₹${paidAmount} (balance ₹${r2(calc.net - paidAmount)} to next month)` : ""),
    }
}

/** Attendance query range for a period, padded a day each side (the lib filters by IST date). */
export function periodDateRange(period: { from: string; to: string }) {
    const [fy, fm, fd] = period.from.split("-").map(Number)
    const [ty, tm, td] = period.to.split("-").map(Number)
    return { gte: new Date(Date.UTC(fy, fm - 1, fd - 1)), lt: new Date(Date.UTC(ty, tm - 1, td + 2)) }
}

/**
 * Recompute the saved payroll of `employeeId` for the month containing `date`
 * ("YYYY-MM-DD"), then the month after if that is saved too. No-op when nothing
 * is saved. Never throws (a punch edit must not fail because of this).
 */
export async function refreshSavedPayroll(employeeId: string, date: string) {
    try {
        let [year, month] = date.split("-").map(Number)
        for (let step = 0; step < 2; step++) {
            const changed = await refreshMonth(employeeId, year, month)
            if (!changed) break
            month += 1
            if (month > 12) { month = 1; year += 1 }
        }
    } catch (e) {
        console.error("[PAYROLL_REFRESH]", e)
    }
}

/** Returns true when a saved row existed and its netSalary changed. */
async function refreshMonth(employeeId: string, year: number, month: number): Promise<boolean> {
    const saved = await prisma.payroll.findUnique({
        where: { employeeId_month_year: { employeeId, month, year } },
    })
    if (!saved) return false

    const period = monthPeriod(year, month)
    const prevMonth = month === 1 ? 12 : month - 1, prevYear = month === 1 ? year - 1 : year
    const [emp, attendance, advances, prev] = await Promise.all([
        prisma.employee.findUnique({
            where: { id: employeeId },
            select: {
                id: true, basicSalary: true, shiftHours: true, shiftStart: true, shiftEnd: true,
                dateOfJoining: true, dateOfLeaving: true,
            },
        }),
        prisma.attendance.findMany({
            where: { employeeId, date: periodDateRange(period) },
            include: { punchLogs: { select: { punchTime: true } } },
        }),
        prisma.advanceAndReimbursement.findMany({
            where: { employeeId, type: "ADVANCE", monthToImpact: month, yearToImpact: year, status: "APPROVED" },
            orderBy: { advanceDate: "asc" },
        }),
        prisma.payroll.findUnique({
            where: { employeeId_month_year: { employeeId, month: prevMonth, year: prevYear } },
            select: { status: true, netSalary: true, paidAmount: true },
        }),
    ])
    if (!emp) return false

    const base = {
        advances: advances.map(a => ({
            date: (a.advanceDate ?? a.createdAt).toISOString().slice(0, 10), amount: a.amount, reason: a.reason,
        })),
        advance: saved.advance,            // keep the advance that was actually cut
        carryForward: carryForwardOf(prev),
    }
    // Saved overtimeHrs = Sunday hours + manual OT; recover the manual OT part
    const noOt = calcHourlyPayroll(emp, attendance, period, { ...base, otHrs: 0 })
    const otHrs = Math.max(0, r2((saved.overtimeHrs ?? 0) - noOt.sundayHours))
    const calc = otHrs ? calcHourlyPayroll(emp, attendance, period, { ...base, otHrs }) : noOt

    if (calc.net === saved.netSalary && calc.gross === saved.grossSalary) return false
    await prisma.payroll.update({
        where: { id: saved.id },
        data: payrollFields(calc, saved.paidAmount),
    })
    return calc.net !== saved.netSalary
}
