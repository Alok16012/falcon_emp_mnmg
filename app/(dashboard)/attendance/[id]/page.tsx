"use client"
import { useState, useEffect, useCallback, Fragment } from "react"
import { useParams, useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { format, endOfMonth } from "date-fns"
import { toast } from "sonner"
import {
    ArrowLeft, Download, Calendar, Clock, CheckCircle, XCircle, LogIn, LogOut, ChevronDown, Pencil, Plus, X, CalendarCheck
} from "lucide-react"
import { canAccessModule } from "@/lib/modules"
import { resolveInOut, spanHours, MANUAL_IN, MANUAL_OUT } from "@/lib/punchTimes"

type PunchLog = { punchNumber: number; punchType: string; punchTime: string }
type AttRecord = {
    date?: string
    status: string
    checkIn?: string | null
    checkOut?: string | null
    workingHrs?: number
    remarks?: string | null
    punchLogs?: PunchLog[]
    filler?: boolean // a day with no attendance row, shown so it can be marked
}
type Employee = {
    id: string; employeeId: string; firstName: string; lastName: string
    designation?: string; employeeCategory: string
    department?: { name: string }
}

const STATUS_COLOR: Record<string, { color: string; bg: string; label: string }> = {
    PRESENT:    { color: "#16a34a", bg: "#dcfce7", label: "Present" },
    ABSENT:     { color: "#dc2626", bg: "#fee2e2", label: "Absent" },
    HALF_DAY:   { color: "#d97706", bg: "#fef3c7", label: "Half Day" },
    HOLIDAY:    { color: "#7c3aed", bg: "#ede9fe", label: "Holiday" },
    PAID_LEAVE: { color: "#0d9488", bg: "#ccfbf1", label: "Paid Leave" },
    WEEKLY_OFF: { color: "#6b7280", bg: "#f3f4f6", label: "Weekly Off" },
    NO_PUNCH:   { color: "#dc2626", bg: "#fee2e2", label: "No Punch" },
    SUNDAY:     { color: "#6b7280", bg: "#f3f4f6", label: "Sunday" },
}

// Statuses that can be set by hand from "Mark Day"
const MARK_OPTIONS = [
    { value: "PAID_LEAVE", label: "Paid Leave", hint: "Paid — no salary cut (e.g. Diwali)" },
    { value: "HOLIDAY",    label: "Holiday",    hint: "Paid company holiday — no salary cut" },
    { value: "PRESENT",    label: "Present",    hint: "Full shift paid (no punch times needed)" },
    { value: "HALF_DAY",   label: "Half Day",   hint: "Half shift paid" },
    { value: "ABSENT",     label: "Absent",     hint: "1 day cut in payroll" },
]

const dayKey = (iso: string) => format(new Date(iso), "yyyy-MM-dd")
/** Every YYYY-MM-DD from `from` to `to` (inclusive). */
function daysBetween(from: string, to: string): string[] {
    const out: string[] = []
    for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 86_400_000)
        out.push(new Date(t).toISOString().slice(0, 10))
    return out
}
/** Records plus a filler row for each day with no record, newest first. */
function withMissingDays(records: AttRecord[], from: string, to: string): AttRecord[] {
    if (!from || from > to) return records
    const have = new Set(records.filter(r => r.date).map(r => dayKey(r.date as string)))
    const fillers: AttRecord[] = daysBetween(from, to).filter(k => !have.has(k)).map(k => ({
        date: `${k}T00:00:00Z`, filler: true,
        status: new Date(`${k}T00:00:00Z`).getUTCDay() === 0 ? "SUNDAY" : "NO_PUNCH",
    }))
    return [...records, ...fillers].sort((a, b) => +new Date(b.date as string) - +new Date(a.date as string))
}

// IN/OUT by TIME from the punch logs (first = IN, latest later = OUT); a
// manual IN/OUT added from this page wins for its side. See lib/punchTimes.
function punchIn(rec?: AttRecord): string {
    if (!rec) return ""
    if (rec.punchLogs?.length) return resolveInOut(rec.punchLogs).in?.toISOString() ?? ""
    return rec.checkIn || ""
}
function punchOut(rec?: AttRecord): string {
    if (!rec) return ""
    if (rec.punchLogs?.length) return resolveInOut(rec.punchLogs).out?.toISOString() ?? ""
    return rec.checkOut || ""
}
function totalHrs(rec?: AttRecord): number {
    if (!rec) return 0
    if (rec.workingHrs) return rec.workingHrs
    if (rec.punchLogs?.length) {
        const { in: i, out: o } = resolveInOut(rec.punchLogs)
        return spanHours(i, o)
    }
    return 0
}
// ISO instant → "HH:mm" in the viewer's (IST) clock, for <input type="time">
const toTimeInput = (iso: string) => iso ? format(new Date(iso), "HH:mm") : ""
// Format decimal hours (e.g. 4.5) as "4 hr 30 min"
function fmtHrsMin(dec: number): string {
    if (!dec || dec <= 0) return "—"
    const totalMin = Math.round(dec * 60)
    const h = Math.floor(totalMin / 60)
    const m = totalMin % 60
    if (h && m) return `${h} hr ${m} min`
    if (h) return `${h} hr`
    return `${m} min`
}
function fmtTime(dt: string): string {
    if (!dt) return "—"
    const d = new Date(dt)
    return isNaN(d.getTime()) ? "—" : format(d, "hh:mm a")
}

export default function EmployeeAttendancePage() {
    const { id } = useParams<{ id: string }>()
    const router = useRouter()
    const [emp, setEmp] = useState<Employee | null>(null)
    const [history, setHistory] = useState<AttRecord[]>([])
    const [loading, setLoading] = useState(true)
    const [month, setMonth] = useState("ALL") // "ALL" or "YYYY-MM"
    const [expanded, setExpanded] = useState<number | null>(null)
    const { data: session } = useSession()
    const canEdit = canAccessModule(session?.user, "attendance_edit")
    // Manual punch editor: date is fixed when editing a row, free for "Add Punch"
    // orig* = the times shown when the editor opened; an unchanged machine time is not saved as manual
    type PunchEdit = { date: string; checkIn: string; checkOut: string; fixedDate: boolean; origIn: string; origOut: string; manualIn: boolean; manualOut: boolean }
    const [editing, setEditing] = useState<PunchEdit | null>(null)
    const [savingPunch, setSavingPunch] = useState(false)
    // "Mark Day" editor: set a day's status by hand (Paid Leave / Holiday / …)
    const [marking, setMarking] = useState<{ date: string; status: string; remarks: string } | null>(null)
    const [savingMark, setSavingMark] = useState(false)

    const saveMark = async () => {
        if (!marking) return
        setSavingMark(true)
        try {
            const res = await fetch("/api/attendance/status", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ employeeId: id, date: marking.date, status: marking.status, remarks: marking.remarks }),
            })
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Save failed")
            toast.success("Day mark ho gaya")
            setMarking(null)
            load()
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Save failed")
        } finally { setSavingMark(false) }
    }

    const savePunch = async () => {
        if (!editing) return
        if (!editing.date) { toast.error("Date choose karo"); return }
        if (!editing.checkIn && !editing.checkOut && !editing.fixedDate) { toast.error("Punch In ya Punch Out time daalo"); return }
        setSavingPunch(true)
        try {
            const res = await fetch("/api/attendance/punch", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    employeeId: id, date: editing.date,
                    checkIn: editing.checkIn === editing.origIn && !editing.manualIn ? "" : editing.checkIn,
                    checkOut: editing.checkOut === editing.origOut && !editing.manualOut ? "" : editing.checkOut,
                }),
            })
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Save failed")
            toast.success("Punch time save ho gaya")
            setEditing(null)
            load()
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Save failed")
        } finally { setSavingPunch(false) }
    }

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const [e, a] = await Promise.all([
                fetch(`/api/employees/${id}`).then(r => r.ok ? r.json() : null),
                fetch(`/api/attendance?employeeId=${id}`).then(r => r.ok ? r.json() : []),
            ])
            setEmp(e)
            setHistory(Array.isArray(a) ? a : [])
        } catch { toast.error("Failed to load attendance") }
        finally { setLoading(false) }
    }, [id])

    useEffect(() => { if (id) load() }, [id, load])

    // Months present in data for the filter dropdown
    const months = Array.from(new Set(
        history.filter(r => r.date).map(r => format(new Date(r.date as string), "yyyy-MM"))
    )).sort().reverse()

    // Show every day (also days with no punch) so a missed day can be marked
    const today = format(new Date(), "yyyy-MM-dd")
    const firstRecord = history.filter(r => r.date).map(r => dayKey(r.date as string)).sort()[0] ?? ""
    const filtered = month === "ALL"
        ? withMissingDays(history, firstRecord, today)
        : withMissingDays(
            history.filter(r => r.date && format(new Date(r.date), "yyyy-MM") === month),
            `${month}-01`,
            [format(endOfMonth(new Date(`${month}-01T00:00:00`)), "yyyy-MM-dd"), today].sort()[0],
        )

    const totals = {
        days: filtered.filter(r => !r.filler).length,
        present: filtered.filter(r => r.status === "PRESENT").length,
        absent: filtered.filter(r => r.status === "ABSENT" || r.status === "NO_PUNCH").length,
        hours: filtered.reduce((s, r) => s + totalHrs(r), 0),
    }

    const exportCSV = () => {
        if (!emp) return
        const rows = [["Date", "Day", "Punch In", "Punch Out", "Total Hours", "Status", "Remarks"]]
        filtered.forEach(r => {
            rows.push([
                r.date ? format(new Date(r.date), "dd-MM-yyyy") : "",
                r.date ? format(new Date(r.date), "EEEE") : "",
                fmtTime(punchIn(r)),
                fmtTime(punchOut(r)),
                fmtHrsMin(totalHrs(r)),
                STATUS_COLOR[r.status]?.label || r.status,
                r.remarks || "",
            ])
        })
        const csv = rows.map(row => row.map(c => `"${c}"`).join(",")).join("\n")
        const blob = new Blob([csv], { type: "text/csv" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `${emp.firstName}-${emp.lastName}-attendance${month !== "ALL" ? `-${month}` : ""}.csv`
        a.click()
        URL.revokeObjectURL(url)
    }

    return (
        <div className="flex flex-col gap-4 md:gap-6 p-4 md:p-6">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <button onClick={() => router.push("/attendance")}
                    className="flex items-center gap-2 text-[13px] text-[var(--text2)] hover:text-[var(--text)] transition-colors">
                    <ArrowLeft size={16} /> Back to Attendance
                </button>
                <div className="flex items-center gap-2">
                {canEdit && (
                    <button onClick={() => setEditing({ date: format(new Date(), "yyyy-MM-dd"), checkIn: "", checkOut: "", fixedDate: false, origIn: "", origOut: "", manualIn: false, manualOut: false })}
                        className="flex items-center gap-2 px-4 py-2 border border-[var(--border)] bg-white text-[var(--text)] rounded-[9px] text-[13px] font-semibold hover:bg-[var(--surface2)] transition-colors">
                        <Plus size={15} /> Add Punch
                    </button>
                )}
                <button onClick={exportCSV} disabled={filtered.length === 0}
                    className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] text-white rounded-[9px] text-[13px] font-semibold disabled:opacity-60 hover:bg-[#0847c7] transition-colors">
                    <Download size={15} /> Download Excel
                </button>
                </div>
            </div>

            {/* Employee card */}
            <div className="bg-white border border-[var(--border)] rounded-[12px] p-5 flex items-center gap-4">
                <div className="w-14 h-14 rounded-full bg-[var(--accent-light)] flex items-center justify-center text-[20px] font-bold text-[var(--accent-text)]">
                    {emp ? `${emp.firstName[0]}${emp.lastName[0]}` : "…"}
                </div>
                <div>
                    <h1 className="text-[20px] font-bold text-[var(--text)]">
                        {emp ? `${emp.firstName} ${emp.lastName}` : "Loading…"}
                    </h1>
                    <p className="text-[13px] text-[var(--text3)]">
                        {emp?.employeeId}
                        {emp?.department ? ` · ${emp.department.name}` : ""}
                        {emp ? ` · ${emp.employeeCategory === "LABOUR" ? "🔧 Labour" : "👔 Staff"}` : ""}
                    </p>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                    { label: "Total Days", count: totals.days, icon: <Calendar size={16} />, color: "#6b7280", bg: "#f3f4f6" },
                    { label: "Present", count: totals.present, icon: <CheckCircle size={16} />, color: "#16a34a", bg: "#dcfce7" },
                    { label: "Absent", count: totals.absent, icon: <XCircle size={16} />, color: "#dc2626", bg: "#fee2e2" },
                    { label: "Total Hours", count: fmtHrsMin(totals.hours), icon: <Clock size={16} />, color: "#2563eb", bg: "#dbeafe" },
                ].map(s => (
                    <div key={s.label} className="bg-white border border-[var(--border)] rounded-[12px] p-4">
                        <div className="flex items-center justify-between">
                            <p className="text-[12px] text-[var(--text3)] font-medium">{s.label}</p>
                            <div className="p-1.5 rounded-[6px]" style={{ background: s.bg, color: s.color }}>{s.icon}</div>
                        </div>
                        <p className="text-[24px] font-bold mt-1" style={{ color: s.color }}>{s.count}</p>
                    </div>
                ))}
            </div>

            {/* Month filter */}
            <div className="flex flex-wrap items-center gap-2 bg-white border border-[var(--border)] rounded-[12px] px-4 py-3">
                <Calendar size={15} className="text-[var(--accent)]" />
                <span className="text-[13px] text-[var(--text3)]">Filter:</span>
                <select value={month} onChange={e => setMonth(e.target.value)}
                    className="h-8 px-2 rounded-[7px] border border-[var(--border)] text-[13px] outline-none bg-white">
                    <option value="ALL">All months</option>
                    {months.map(m => <option key={m} value={m}>{format(new Date(`${m}-01`), "MMMM yyyy")}</option>)}
                </select>
            </div>

            {/* Full log table */}
            <div className="bg-white border border-[var(--border)] rounded-[12px] overflow-hidden">
                {loading ? (
                    <div className="p-6 space-y-2">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-10 bg-[var(--surface2)] rounded-[8px] animate-pulse" />
                        ))}
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="py-16 text-center text-[var(--text3)]">
                        <Calendar size={28} className="mx-auto mb-2 opacity-30" />
                        <p className="text-[13px]">No attendance records</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px]">
                        <thead>
                            <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                                <th className="text-left px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Date</th>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Punch In</th>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Punch Out</th>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Total Hours</th>
                                <th className="text-center px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Status</th>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Remarks</th>
                                {canEdit && <th className="px-2 py-3" />}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                            {filtered.map((r, i) => {
                                const cfg = STATUS_COLOR[r.status] || STATUS_COLOR.ABSENT
                                const pin = punchIn(r)
                                const pout = punchOut(r)
                                const punches = (r.punchLogs || []).slice().sort((a, b) => +new Date(a.punchTime) - +new Date(b.punchTime))
                                const isOpen = expanded === i
                                return (
                                    <Fragment key={i}>
                                    <tr onClick={() => punches.length > 0 && setExpanded(isOpen ? null : i)}
                                        className={`hover:bg-[var(--surface2)] transition-colors ${punches.length > 0 ? "cursor-pointer" : ""}`}>
                                        <td className="px-4 py-3 text-[13px] font-medium text-[var(--text)]">
                                            <div className="flex items-center gap-1.5">
                                                {r.date ? format(new Date(r.date), "dd MMM yyyy, EEE") : "—"}
                                                {punches.length > 0 && (
                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[var(--accent-light)] text-[var(--accent-text)] rounded-[4px] text-[10px] font-bold">
                                                        {punches.length} punch{punches.length > 1 ? "es" : ""}
                                                        <ChevronDown size={10} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`inline-flex items-center gap-1.5 text-[13px] ${pin ? "text-green-700 font-medium" : "text-[var(--text3)]"}`}>
                                                {pin && <LogIn size={12} className="text-green-600" />}{fmtTime(pin)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`inline-flex items-center gap-1.5 text-[13px] ${pout ? "text-red-600 font-medium" : "text-[var(--text3)]"}`}>
                                                {pout && <LogOut size={12} className="text-red-500" />}{fmtTime(pout)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-[13px] font-bold text-[var(--text)]">
                                            {fmtHrsMin(totalHrs(r))}
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <span className="px-2.5 py-1 rounded-[6px] text-[11px] font-bold" style={{ background: cfg.bg, color: cfg.color }}>
                                                {cfg.label}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-[12px] text-[var(--text2)]">{r.remarks || "—"}</td>
                                        {canEdit && (
                                            <td className="px-2 py-3 text-right whitespace-nowrap">
                                                <button title="Mark day — Paid Leave / Holiday / Present"
                                                    onClick={e => {
                                                        e.stopPropagation()
                                                        if (!r.date) return
                                                        setMarking({
                                                            date: dayKey(r.date),
                                                            status: r.filler || !MARK_OPTIONS.some(o => o.value === r.status) ? "PAID_LEAVE" : r.status,
                                                            remarks: r.filler || r.remarks?.startsWith("Manual punch") ? "" : (r.remarks || ""),
                                                        })
                                                    }}
                                                    className="p-1.5 rounded-[6px] text-[var(--text3)] hover:text-teal-600 hover:bg-teal-50 transition-colors">
                                                    <CalendarCheck size={14} />
                                                </button>
                                                <button title="Punch In / Out edit karo"
                                                    onClick={e => {
                                                        e.stopPropagation()
                                                        if (!r.date) return
                                                        const logs = r.punchLogs || []
                                                        setEditing({
                                                            date: format(new Date(r.date), "yyyy-MM-dd"), fixedDate: true,
                                                            checkIn: toTimeInput(pin), checkOut: toTimeInput(pout),
                                                            origIn: toTimeInput(pin), origOut: toTimeInput(pout),
                                                            manualIn: logs.some(p => p.punchType === MANUAL_IN),
                                                            manualOut: logs.some(p => p.punchType === MANUAL_OUT),
                                                        })
                                                    }}
                                                    className="p-1.5 rounded-[6px] text-[var(--text3)] hover:text-[var(--accent)] hover:bg-[var(--accent-light)] transition-colors">
                                                    <Pencil size={14} />
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                    {isOpen && punches.length > 0 && (
                                        <tr className="bg-slate-50">
                                            <td colSpan={canEdit ? 7 : 6} className="px-6 py-2.5">
                                                <div className="flex flex-wrap gap-2 items-center">
                                                    <span className="text-[11px] font-semibold text-slate-500 mr-1">All punches:</span>
                                                    {punches.map((p, pi) => {
                                                        // Highlight the punches used as IN / OUT; manual ones are marked ✏️
                                                        const t = new Date(p.punchTime).toISOString()
                                                        const isIn = t === pin, isOut = t === pout && !isIn
                                                        const manual = p.punchType === MANUAL_IN || p.punchType === MANUAL_OUT
                                                        const label = `${manual ? "✏️ Manual " : ""}${isIn ? "🟢 IN" : isOut ? "🔴 OUT" : "⚪ Punch"}`
                                                        const cls = isIn ? "bg-emerald-100 text-emerald-700" : isOut ? "bg-red-100 text-red-600" : "bg-slate-200 text-slate-600"
                                                        return (
                                                            <span key={pi} className={`flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${cls}`}>
                                                                {label} · {fmtTime(p.punchTime)}
                                                            </span>
                                                        )
                                                    })}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                    </Fragment>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="border-t-2 border-[var(--border)] bg-[var(--surface2)]">
                                <td className="px-4 py-3 text-[12px] font-semibold text-[var(--text3)]">TOTAL</td>
                                <td colSpan={2}></td>
                                <td className="px-4 py-3 text-[13px] font-bold text-[var(--accent-text)]">{fmtHrsMin(totals.hours)}</td>
                                <td colSpan={canEdit ? 3 : 2}></td>
                            </tr>
                        </tfoot>
                    </table>
                    </div>
                )}
            </div>

            {/* Mark Day editor */}
            {marking && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !savingMark && setMarking(null)}>
                    <div className="w-full max-w-[380px] bg-white rounded-[14px] p-5 shadow-xl" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-1">
                            <h2 className="text-[16px] font-bold text-[var(--text)]">Mark Day</h2>
                            <button onClick={() => setMarking(null)} className="p-1 text-[var(--text3)] hover:text-[var(--text)]"><X size={18} /></button>
                        </div>
                        <p className="text-[13px] text-[var(--text3)] mb-4">{format(new Date(`${marking.date}T00:00:00`), "dd MMM yyyy, EEEE")}</p>
                        <div className="flex flex-col gap-2">
                            {MARK_OPTIONS.map(o => (
                                <label key={o.value}
                                    className={`flex items-start gap-2.5 px-3 py-2 rounded-[9px] border cursor-pointer transition-colors ${marking.status === o.value ? "border-[var(--accent)] bg-[var(--accent-light)]" : "border-[var(--border)] hover:bg-[var(--surface2)]"}`}>
                                    <input type="radio" name="mark-status" value={o.value} checked={marking.status === o.value}
                                        onChange={() => setMarking({ ...marking, status: o.value })} className="mt-1" />
                                    <span>
                                        <span className="block text-[13px] font-semibold" style={{ color: STATUS_COLOR[o.value]?.color }}>{o.label}</span>
                                        <span className="block text-[11px] text-[var(--text3)]">{o.hint}</span>
                                    </span>
                                </label>
                            ))}
                            <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--text3)] mt-1">
                                Remarks
                                <input type="text" value={marking.remarks} placeholder="e.g. Diwali"
                                    onChange={e => setMarking({ ...marking, remarks: e.target.value })}
                                    className="h-9 px-2 rounded-[8px] border border-[var(--border)] text-[14px] text-[var(--text)] outline-none" />
                            </label>
                            <p className="text-[11px] text-[var(--text3)]">Punch times nahi badlenge. Payroll is din ko is status ke hisaab se gine ga.</p>
                            <button onClick={saveMark} disabled={savingMark}
                                className="h-10 mt-1 bg-[var(--accent)] text-white rounded-[9px] text-[14px] font-semibold disabled:opacity-60 hover:bg-[#0847c7] transition-colors">
                                {savingMark ? "Saving…" : "Save"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Manual punch editor */}
            {editing && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !savingPunch && setEditing(null)}>
                    <div className="w-full max-w-[380px] bg-white rounded-[14px] p-5 shadow-xl" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-[16px] font-bold text-[var(--text)]">
                                {editing.fixedDate ? "Edit Punch" : "Add Punch"}
                            </h2>
                            <button onClick={() => setEditing(null)} className="p-1 text-[var(--text3)] hover:text-[var(--text)]"><X size={18} /></button>
                        </div>
                        <div className="flex flex-col gap-3">
                            <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--text3)]">
                                Date
                                <input type="date" value={editing.date} disabled={editing.fixedDate}
                                    onChange={e => setEditing({ ...editing, date: e.target.value })}
                                    className="h-9 px-2 rounded-[8px] border border-[var(--border)] text-[14px] text-[var(--text)] outline-none disabled:bg-[var(--surface2)]" />
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="flex flex-col gap-1 text-[12px] font-semibold text-green-700">
                                    Punch In
                                    <input type="time" value={editing.checkIn}
                                        onChange={e => setEditing({ ...editing, checkIn: e.target.value })}
                                        className="h-9 px-2 rounded-[8px] border border-[var(--border)] text-[14px] text-[var(--text)] outline-none" />
                                </label>
                                <label className="flex flex-col gap-1 text-[12px] font-semibold text-red-600">
                                    Punch Out
                                    <input type="time" value={editing.checkOut}
                                        onChange={e => setEditing({ ...editing, checkOut: e.target.value })}
                                        className="h-9 px-2 rounded-[8px] border border-[var(--border)] text-[14px] text-[var(--text)] outline-none" />
                                </label>
                            </div>
                            <p className="text-[11px] text-[var(--text3)]">
                                Machine ki punch delete nahi hoti. Khaali chhodo toh machine wala time hi rahega.
                            </p>
                            <button onClick={savePunch} disabled={savingPunch}
                                className="h-10 mt-1 bg-[var(--accent)] text-white rounded-[9px] text-[14px] font-semibold disabled:opacity-60 hover:bg-[#0847c7] transition-colors">
                                {savingPunch ? "Saving…" : "Save"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
