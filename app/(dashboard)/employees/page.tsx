"use client"
import { useState, useEffect, useCallback, useRef } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
    Plus, Search, UserCheck, X, Loader2, Users,
    Calendar, TrendingDown, Edit2, Eye, ChevronDown,
    CheckCircle, Clock, Building2, Briefcase, Phone, Mail,
    FileText, IndianRupee, MoreVertical, ShieldOff, ShieldCheck, Trash2,
    User, CreditCard, MapPin, LogOut, Download, Upload, Link2
} from "lucide-react"
import { format } from "date-fns"
import * as XLSX from "xlsx"
import { daysInMonth, dailyRateOf, hourlyRateOf } from "@/lib/utils"

// ─── Types ────────────────────────────────────────────────────────────────────

type Employee = {
    id: string
    employeeId: string
    firstName: string
    middleName?: string
    lastName: string
    email?: string
    phone: string
    alternatePhone?: string
    designation?: string
    branchId: string
    departmentId?: string
    status: string
    employmentType: string
    salaryType?: string
    basicSalary: number
    dateOfJoining?: string
    dateOfLeaving?: string
    dateOfBirth?: string
    gender?: string
    address?: string
    city?: string
    state?: string
    pincode?: string
    aadharNumber?: string
    panNumber?: string
    bankAccountNumber?: string
    bankIFSC?: string
    bankName?: string
    bankBranch?: string
    managerId?: string
    notes?: string
    photo?: string
    createdAt: string
    branch: { id: string; name: string }
    department?: { id: string; name: string }
    _count: { attendances: number; leaves: number }
    // New fields
    nameAsPerAadhar?: string
    fathersName?: string
    bloodGroup?: string
    maritalStatus?: string
    nationality?: string
    religion?: string
    caste?: string
    uan?: string
    pfNumber?: string
    esiNumber?: string
    labourCardNo?: string
    emergencyContact1Name?: string
    emergencyContact1Phone?: string
    emergencyContact2Name?: string
    emergencyContact2Phone?: string
    safetyGoggles?: boolean
    safetyGloves?: boolean
    safetyHelmet?: boolean
    safetyMask?: boolean
    safetyJacket?: boolean
    safetyEarMuffs?: boolean
    safetyShoes?: boolean
    shiftHours?: string
    shiftStart?: string
    shiftEnd?: string
    dailyRate?: string
    employeeCategory?: string
}

type Department = { id: string; name: string; branchId: string }

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
    ACTIVE: { label: "Active", color: "#1a9e6e", bg: "#e8f7f1", border: "#6ee7b7" },
    INACTIVE: { label: "Inactive", color: "#6b7280", bg: "#f9fafb", border: "#e5e7eb" },
    ON_LEAVE: { label: "On Leave", color: "#f59e0b", bg: "#fffbeb", border: "#fde68a" },
    TERMINATED: { label: "Terminated", color: "#dc2626", bg: "#fef2f2", border: "#fecaca" },
    RESIGNED: { label: "Resigned", color: "#8b5cf6", bg: "#f5f3ff", border: "#ddd6fe" },
}

const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract", "Daily Wage"]
const SALARY_TYPES = ["Monthly", "Daily", "Hourly"]

// Shift timing helpers ("HH:MM" 24h <-> 12h label + duration)
function shiftHoursFromTimes(start?: string | null, end?: string | null): number {
    if (!start || !end) return 0
    const toMin = (t: string) => {
        const [h, m] = String(t).split(":").map(Number)
        if (Number.isNaN(h) || Number.isNaN(m)) return null
        return h * 60 + m
    }
    const s = toMin(start), e = toMin(end)
    if (s == null || e == null) return 0
    let diff = e - s
    if (diff <= 0) diff += 24 * 60 // overnight shift
    return Math.round((diff / 60) * 100) / 100
}
function fmt12(t?: string | null): string {
    if (!t) return ""
    const [h, m] = String(t).split(":").map(Number)
    if (Number.isNaN(h)) return ""
    const ampm = h >= 12 ? "PM" : "AM"
    const hr = h % 12 === 0 ? 12 : h % 12
    return `${hr}:${String(m || 0).padStart(2, "0")} ${ampm}`
}
function shiftTimeLabel(start?: string | null, end?: string | null): string {
    if (!start || !end) return ""
    return `${fmt12(start)} – ${fmt12(end)}`
}

const AVATAR_COLORS = ["#1a9e6e", "#3b82f6", "#8b5cf6", "#f59e0b", "#ef4444", "#06b6d4", "#f97316"]

function getAvatarColor(firstName: string, lastName: string) {
    const idx = (firstName.charCodeAt(0) + (lastName.charCodeAt(0) || 0)) % AVATAR_COLORS.length
    return AVATAR_COLORS[idx]
}

// ─── Avatar ───────────────────────────────────────────────────────────────────

function Avatar({ firstName, lastName, photo, size = 40 }: {
    firstName: string; lastName: string; photo?: string; size?: number
}) {
    const initials = `${firstName[0] || ""}${lastName[0] || ""}`.toUpperCase()
    const bg = getAvatarColor(firstName, lastName)

    if (photo) {
        return (
            <img
                src={photo}
                alt={`${firstName} ${lastName}`}
                style={{ width: size, height: size }}
                className="rounded-full object-cover shrink-0"
            />
        )
    }
    return (
        <div
            style={{ width: size, height: size, background: bg, fontSize: size * 0.33 }}
            className="rounded-full flex items-center justify-center text-white font-semibold shrink-0 select-none"
        >
            {initials}
        </div>
    )
}

// ─── Mask helpers ─────────────────────────────────────────────────────────────

function maskAadhar(v?: string) {
    if (!v) return "—"
    return `XXXX-XXXX-${v.slice(-4)}`
}
function maskPAN(v?: string) {
    if (!v) return "—"
    return `XXXXX${v.slice(-5)}`
}
function maskBank(v?: string) {
    if (!v) return "—"
    return `XXXXXX${v.slice(-4)}`
}
function fmtRupee(n?: number) {
    if (n === undefined || n === null) return "—"
    return `₹${n.toLocaleString("en-IN")}`
}
function getMonthName(m: number) {
    return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1] || ""
}

// ─── Info Item ────────────────────────────────────────────────────────────────

function InfoItem({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
    return (
        <div className="flex items-start gap-2 p-3 rounded-[10px] bg-[var(--surface2)]/40 border border-[var(--border)]">
            {icon && <span className="text-[var(--text3)] mt-0.5 shrink-0">{icon}</span>}
            <div className="min-w-0">
                <p className="text-[10.5px] text-[var(--text3)] font-medium uppercase tracking-[0.4px]">{label}</p>
                <p className="text-[13px] text-[var(--text)] font-medium break-all">{value || "—"}</p>
            </div>
        </div>
    )
}

// ─── Add/Edit Modal ───────────────────────────────────────────────────────────

type ModalForm = {
    employeeCategory: string  // LABOUR or STAFF
    firstName: string; lastName: string; email: string; phone: string; alternatePhone: string
    dateOfBirth: string; gender: string; aadharNumber: string; panNumber: string
    designation: string; departmentId: string; managerId: string
    dateOfJoining: string; employmentType: string; salaryType: string; basicSalary: string
    dailyRate: string  // For LABOUR
    shiftHours: string  // auto-computed from shift timing
    shiftStart: string  // shift start time e.g. "08:00"
    shiftEnd: string    // shift end time e.g. "20:00"
    address: string; city: string; state: string; pincode: string
    bankName: string; bankBranch: string; bankAccountNumber: string; bankIFSC: string
    status: string; notes: string
    photo: string  // base64 face photo for kiosk punch
    // Compliance
    middleName: string; nameAsPerAadhar: string; fathersName: string; bloodGroup: string
    maritalStatus: string; nationality: string; religion: string; caste: string
    uan: string; pfNumber: string; esiNumber: string; labourCardNo: string
    emergencyContact1Name: string; emergencyContact1Phone: string
    emergencyContact2Name: string; emergencyContact2Phone: string
}

const EMPTY_FORM: ModalForm = {
    employeeCategory: "LABOUR",
    firstName: "", lastName: "", email: "", phone: "", alternatePhone: "",
    dateOfBirth: "", gender: "", aadharNumber: "", panNumber: "",
    designation: "", departmentId: "", managerId: "",
    dateOfJoining: "", employmentType: "Full-time", salaryType: "Monthly", basicSalary: "",
    dailyRate: "", shiftHours: "8", shiftStart: "09:00", shiftEnd: "17:00",
    address: "", city: "", state: "", pincode: "",
    bankName: "", bankBranch: "", bankAccountNumber: "", bankIFSC: "",
    status: "ACTIVE", notes: "",
    photo: "",
    // Compliance
    middleName: "", nameAsPerAadhar: "", fathersName: "", bloodGroup: "",
    maritalStatus: "", nationality: "Indian", religion: "", caste: "",
    uan: "", pfNumber: "", esiNumber: "", labourCardNo: "",
    emergencyContact1Name: "", emergencyContact1Phone: "",
    emergencyContact2Name: "", emergencyContact2Phone: "",
}


function EmployeeModal({
    open, onClose, onSaved, employee,
}: {
    open: boolean; onClose: () => void; onSaved: () => void; employee?: Employee | null
}) {
    const [loading, setLoading] = useState(false)
    const [departments, setDepartments] = useState<Department[]>([])
    const [activeTab, setActiveTab] = useState<"personal" | "employment">("personal")
    const [form, setForm] = useState<ModalForm>(EMPTY_FORM)
    const [cameraOpen, setCameraOpen] = useState(false)
    const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
    const videoRef = useRef<HTMLVideoElement>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)

    const startCamera = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false })
            setCameraStream(stream)
            setCameraOpen(true)
            setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = stream }, 100)
        } catch { toast.error("Camera access denied") }
    }

    const stopCamera = () => {
        cameraStream?.getTracks().forEach(t => t.stop())
        setCameraStream(null)
        setCameraOpen(false)
    }

    const capturePhoto = () => {
        if (!videoRef.current || !canvasRef.current) return
        const v = videoRef.current
        const c = canvasRef.current
        c.width = v.videoWidth
        c.height = v.videoHeight
        c.getContext("2d")?.drawImage(v, 0, 0)
        const dataUrl = c.toDataURL("image/jpeg", 0.8)
        setForm(f => ({ ...f, photo: dataUrl }))
        stopCamera()
        toast.success("Photo captured!")
    }

    useEffect(() => { if (!open) stopCamera() }, [open])

    useEffect(() => {
        if (!open) return
        setActiveTab("personal")
        if (employee) {
            setForm({
                employeeCategory: (employee as any).employeeCategory || "STAFF",
                firstName: employee.firstName,
                lastName: employee.lastName,
                email: employee.email || "",
                phone: employee.phone,
                alternatePhone: employee.alternatePhone || "",
                dateOfBirth: employee.dateOfBirth ? employee.dateOfBirth.split("T")[0] : "",
                gender: employee.gender || "",
                aadharNumber: employee.aadharNumber || "",
                panNumber: employee.panNumber || "",
                designation: employee.designation || "",
                departmentId: employee.departmentId || "",
                managerId: employee.managerId || "",
                dateOfJoining: employee.dateOfJoining ? employee.dateOfJoining.split("T")[0] : "",
                employmentType: employee.employmentType,
                salaryType: employee.salaryType || "Monthly",
                basicSalary: employee.basicSalary.toString(),
                dailyRate: (employee as any).dailyRate?.toString() || "",
                shiftHours: (employee as any).shiftHours?.toString() || "8",
                shiftStart: (employee as any).shiftStart || "09:00",
                shiftEnd: (employee as any).shiftEnd || "17:00",
                address: employee.address || "",
                city: employee.city || "",
                state: employee.state || "",
                pincode: employee.pincode || "",
                bankName: employee.bankName || "",
                bankBranch: employee.bankBranch || "",
                bankAccountNumber: employee.bankAccountNumber || "",
                bankIFSC: employee.bankIFSC || "",
                status: employee.status,
                notes: employee.notes || "",
                // Compliance
                middleName: employee.middleName || "",
                nameAsPerAadhar: employee.nameAsPerAadhar || "",
                fathersName: employee.fathersName || "",
                bloodGroup: employee.bloodGroup || "",
                maritalStatus: employee.maritalStatus || "",
                nationality: employee.nationality || "Indian",
                religion: employee.religion || "",
                caste: employee.caste || "",
                uan: employee.uan || "",
                pfNumber: employee.pfNumber || "",
                esiNumber: employee.esiNumber || "",
                labourCardNo: employee.labourCardNo || "",
                emergencyContact1Name: employee.emergencyContact1Name || "",
                emergencyContact1Phone: employee.emergencyContact1Phone || "",
                emergencyContact2Name: employee.emergencyContact2Name || "",
                emergencyContact2Phone: employee.emergencyContact2Phone || "",
                photo: employee.photo || "",
            })
        } else {
            setForm(EMPTY_FORM)
        }
    }, [employee, open])

    useEffect(() => {
        if (!open) return
        fetch("/api/departments")
            .then(r => r.json())
            .then(data => setDepartments(Array.isArray(data) ? data : []))
            .catch(() => setDepartments([]))
    }, [open])

    // Add a department from the form ("Checking", "Packing" …) and select it
    const [addingDept, setAddingDept] = useState(false)
    const addDepartment = async () => {
        const name = window.prompt("New department name (e.g. Checking, Fitting, Packing)")?.trim()
        if (!name) return
        setAddingDept(true)
        try {
            const res = await fetch("/api/departments", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
            })
            if (!res.ok) throw new Error(await res.text() || "Could not add department")
            const d: Department = await res.json()
            setDepartments(prev => prev.some(x => x.id === d.id) ? prev : [...prev, d].sort((a, b) => a.name.localeCompare(b.name)))
            setForm(f => ({ ...f, departmentId: d.id }))
            toast.success(`Department "${d.name}" ready`)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Could not add department")
        } finally { setAddingDept(false) }
    }

    const set = (key: keyof ModalForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setForm(f => ({ ...f, [key]: e.target.value }))

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!form.firstName.trim()) {
            toast.error("First name is required")
            return
        }
        setLoading(true)
        try {
            const url = employee ? `/api/employees/${employee.id}` : "/api/employees"
            const method = employee ? "PUT" : "POST"
            // basicSalary is the MONTHLY salary. Store the daily rate for THIS month
            // (monthly ÷ calendar days) so listings have a figure to show; payroll
            // recomputes it for whichever month is being paid, so the stored value is
            // a display convenience, never the source of truth.
            const monthly = parseFloat(form.basicSalary || "0")
            const derivedDaily = monthly > 0 ? dailyRateOf(monthly).toFixed(2) : form.dailyRate
            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...form, dailyRate: derivedDaily }),
            })
            if (!res.ok) throw new Error(await res.text())
            toast.success(employee ? "Employee updated!" : "Employee added!")
            onSaved()
            onClose()
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Failed to save")
        } finally {
            setLoading(false)
        }
    }

    if (!open) return null


    const tabCls = (t: string) =>
        `px-4 py-2.5 text-[12px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${activeTab === t
            ? "border-[var(--accent)] text-[var(--accent-text)]"
            : "border-transparent text-[var(--text3)] hover:text-[var(--text)]"
        }`
    const inputCls = "w-full h-9 rounded-[8px] border border-[var(--border)] bg-white px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)] transition-colors"
    const labelCls = "block text-[12px] text-[var(--text2)] mb-1"

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <div className="bg-white rounded-[16px] border border-[var(--border)] w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col shadow-xl">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
                    <h2 className="text-[16px] font-semibold text-[var(--text)]">
                        {employee ? "Edit Employee" : "Add New Employee"}
                    </h2>
                    <button onClick={onClose} className="text-[var(--text3)] hover:text-[var(--text)] p-1 rounded-md hover:bg-[var(--surface2)] transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {/* Employee Category Selector */}
                <div className="px-6 py-3 border-b border-[var(--border)] bg-[var(--surface2)]">
                    <p className="text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] mb-2">Employee Type</p>
                    <div className="flex gap-2">
                        {[
                            { value: "LABOUR", label: "Labour", desc: "Daily wage worker", icon: "🔧" },
                            { value: "STAFF", label: "Staff / Manager", desc: "Monthly salary", icon: "👔" },
                        ].map(opt => (
                            <button key={opt.value} type="button"
                                onClick={() => setForm(f => ({ ...f, employeeCategory: opt.value, salaryType: opt.value === "LABOUR" ? "Daily" : "Monthly" }))}
                                className={`flex-1 flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] border-2 transition-all text-left ${
                                    form.employeeCategory === opt.value
                                        ? "border-[var(--accent)] bg-[var(--accent-light)]"
                                        : "border-[var(--border)] bg-white hover:border-[var(--accent)]"
                                }`}>
                                <span className="text-xl">{opt.icon}</span>
                                <div>
                                    <p className={`text-[13px] font-semibold ${form.employeeCategory === opt.value ? "text-[var(--accent-text)]" : "text-[var(--text)]"}`}>{opt.label}</p>
                                    <p className="text-[11px] text-[var(--text3)]">{opt.desc}</p>
                                </div>
                            </button>
                        ))}
                    </div>
                    {/* Department + designation — used for department-wise payroll */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Department</span>
                            <div className="flex gap-1.5">
                                <select value={form.departmentId} onChange={set("departmentId")} className={inputCls}>
                                    <option value="">— Select department —</option>
                                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                </select>
                                <button type="button" onClick={addDepartment} disabled={addingDept} title="Add new department"
                                    className="h-9 px-2.5 shrink-0 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-light)] disabled:opacity-60">
                                    + New
                                </button>
                            </div>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px]">Designation</span>
                            <input value={form.designation} onChange={set("designation")} placeholder="e.g. Checker, Fitter, Runner Maker"
                                className={inputCls} />
                        </label>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-[var(--border)] px-6 overflow-x-auto">
                    {(["personal", "employment"] as const).map(t => (
                        <button key={t} onClick={() => setActiveTab(t)} className={tabCls(t)}>
                            {t === "personal" ? "Personal Info" : "Employment"}
                        </button>
                    ))}
                </div>

                <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 px-6 py-5">
                    {/* Personal Tab */}
                    {activeTab === "personal" && (
                        <div className="space-y-4">
                            {/* Face Photo Capture */}
                            <div className="border border-[var(--border)] rounded-[10px] p-3 bg-[var(--surface2)]/40">
                                <p className="text-[12px] font-semibold text-[var(--text2)] mb-2">Face Photo <span className="text-[11px] font-normal text-[var(--text3)]">(Punch Kiosk ke liye)</span></p>
                                {cameraOpen ? (
                                    <div className="flex flex-col items-center gap-2">
                                        <video ref={videoRef} autoPlay playsInline className="w-48 h-36 rounded-[8px] object-cover bg-black" />
                                        <canvas ref={canvasRef} className="hidden" />
                                        <div className="flex gap-2">
                                            <button type="button" onClick={capturePhoto}
                                                className="px-3 py-1.5 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-[7px]">
                                                📸 Photo Lo
                                            </button>
                                            <button type="button" onClick={stopCamera}
                                                className="px-3 py-1.5 bg-[var(--surface2)] text-[var(--text2)] text-[12px] rounded-[7px]">
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                ) : form.photo ? (
                                    <div className="flex items-center gap-3">
                                        <img src={form.photo} alt="face" className="w-16 h-16 rounded-full object-cover border-2 border-[var(--accent)]" />
                                        <div>
                                            <p className="text-[12px] text-green-600 font-semibold">✓ Photo saved</p>
                                            <button type="button" onClick={startCamera}
                                                className="text-[11px] text-[var(--accent-text)] underline mt-0.5">
                                                Dobara lo
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <button type="button" onClick={startCamera}
                                        className="flex items-center gap-2 px-3 py-2 border border-dashed border-[var(--border)] rounded-[8px] text-[12px] text-[var(--text3)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] transition-colors w-full justify-center">
                                        📷 Camera se Photo lo
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={labelCls}>First Name *</label>
                                    <input value={form.firstName} onChange={set("firstName")} className={inputCls} placeholder="First name" required />
                                </div>
                                <div>
                                    <label className={labelCls}>Last Name</label>
                                    <input value={form.lastName} onChange={set("lastName")} className={inputCls} placeholder="Last name" />
                                </div>
                                <div>
                                    <label className={labelCls}>Phone</label>
                                    <input value={form.phone} onChange={set("phone")} className={inputCls} placeholder="Phone number" />
                                </div>
                                <div>
                                    <label className={labelCls}>Age</label>
                                    <input
                                        type="number"
                                        min="18" max="70"
                                        value={form.dateOfBirth ? String(new Date().getFullYear() - new Date(form.dateOfBirth).getFullYear()) : ""}
                                        onChange={e => {
                                            const age = parseInt(e.target.value)
                                            if (!isNaN(age) && age > 0) {
                                                const dob = new Date()
                                                dob.setFullYear(dob.getFullYear() - age)
                                                setForm(f => ({ ...f, dateOfBirth: dob.toISOString().split("T")[0] }))
                                            } else {
                                                setForm(f => ({ ...f, dateOfBirth: "" }))
                                            }
                                        }}
                                        placeholder="e.g. 25"
                                        className={inputCls}
                                    />
                                </div>
                                <div>
                                    <label className={labelCls}>Gender</label>
                                    <select value={form.gender} onChange={set("gender")} className={inputCls}>
                                        <option value="">Select</option>
                                        <option value="MALE">Male</option>
                                        <option value="FEMALE">Female</option>
                                        <option value="OTHER">Other</option>
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>Aadhar Number</label>
                                    <input value={form.aadharNumber} onChange={set("aadharNumber")} className={inputCls} placeholder="XXXX XXXX XXXX" />
                                </div>
                                <div className="col-span-2">
                                    <label className={labelCls}>Address</label>
                                    <textarea value={form.address} onChange={set("address")} rows={2}
                                        className={`${inputCls} h-auto py-2 resize-none`} placeholder="House / street / area" />
                                </div>
                                <div>
                                    <label className={labelCls}>City</label>
                                    <input value={form.city} onChange={set("city")} className={inputCls} placeholder="City" />
                                </div>
                                <div>
                                    <label className={labelCls}>State</label>
                                    <input value={form.state} onChange={set("state")} className={inputCls} placeholder="State" />
                                </div>
                                <div>
                                    <label className={labelCls}>Pincode</label>
                                    <input value={form.pincode} onChange={set("pincode")} className={inputCls} placeholder="6-digit pincode" />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Employment Tab */}
                    {activeTab === "employment" && (
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="col-span-2">
                                    <label className={labelCls}>Date of Joining</label>
                                    <input type="date" value={form.dateOfJoining} onChange={set("dateOfJoining")} className={inputCls} />
                                </div>
                                <div className="col-span-2">
                                    <label className={labelCls}>Monthly Salary (₹/month)</label>
                                    <input type="number" value={form.basicSalary} onChange={set("basicSalary")} className={inputCls} placeholder="e.g. 18000" min="0" />
                                </div>
                                <div className="col-span-2">
                                    <label className={labelCls}>Shift Timing</label>
                                    {/* Quick preset shift timings */}
                                    <div className="flex flex-wrap gap-2 mb-2">
                                        {[
                                            { s: "09:00", e: "17:00", label: "9 AM – 5 PM" },
                                            { s: "08:00", e: "20:00", label: "8 AM – 8 PM" },
                                            { s: "10:00", e: "19:00", label: "10 AM – 7 PM" },
                                            { s: "20:00", e: "08:00", label: "8 PM – 8 AM (Night)" },
                                        ].map(opt => {
                                            const active = form.shiftStart === opt.s && form.shiftEnd === opt.e
                                            return (
                                                <button key={opt.label} type="button"
                                                    onClick={() => setForm(f => ({ ...f, shiftStart: opt.s, shiftEnd: opt.e }))}
                                                    className={`px-3 py-1.5 rounded-[8px] border-2 text-[12px] font-medium transition-all ${
                                                        active
                                                            ? "border-[var(--accent)] bg-[var(--accent-light)] text-[var(--accent-text)]"
                                                            : "border-[var(--border)] bg-white text-[var(--text)] hover:border-[var(--accent)]"
                                                    }`}>
                                                    {opt.label}
                                                </button>
                                            )
                                        })}
                                    </div>
                                    {/* Custom start/end time */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <span className="text-[11px] text-[var(--text3)]">Start time</span>
                                            <input type="time" value={form.shiftStart}
                                                onChange={e => setForm(f => ({ ...f, shiftStart: e.target.value }))}
                                                className={inputCls} />
                                        </div>
                                        <div>
                                            <span className="text-[11px] text-[var(--text3)]">End time</span>
                                            <input type="time" value={form.shiftEnd}
                                                onChange={e => setForm(f => ({ ...f, shiftEnd: e.target.value }))}
                                                className={inputCls} />
                                        </div>
                                    </div>
                                    {form.shiftStart && form.shiftEnd && (
                                        <p className="text-[11px] text-[var(--text2)] mt-1.5 font-medium">
                                            {shiftTimeLabel(form.shiftStart, form.shiftEnd)} · {shiftHoursFromTimes(form.shiftStart, form.shiftEnd)} hrs / shift
                                        </p>
                                    )}
                                    {form.basicSalary && (
                                        <p className="text-[11px] text-[var(--text3)] mt-1">
                                            Daily (÷{daysInMonth()}): ₹{dailyRateOf(parseFloat(form.basicSalary || "0")).toFixed(0)} · Hourly (÷{daysInMonth()}÷{shiftHoursFromTimes(form.shiftStart, form.shiftEnd) || "8"}hr): ₹{hourlyRateOf(parseFloat(form.basicSalary || "0"), shiftHoursFromTimes(form.shiftStart, form.shiftEnd) || 8).toFixed(2)}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                </form>

                <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-between">
                    <div className="flex gap-1">
                        {(["personal", "employment"] as const).map((t) => (
                            <div
                                key={t}
                                onClick={() => setActiveTab(t)}
                                className={`h-1.5 rounded-full cursor-pointer transition-all ${activeTab === t ? "w-6 bg-[var(--accent)]" : "w-1.5 bg-[var(--border)]"}`}
                            />
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={onClose} type="button" className="px-4 py-2 text-[13px] font-medium text-[var(--text2)] hover:text-[var(--text)] rounded-[8px] hover:bg-[var(--surface2)] transition-colors">
                            Cancel
                        </button>
                        {activeTab === "personal" ? (
                            <button
                                type="button"
                                onClick={() => setActiveTab("employment")}
                                className="inline-flex items-center gap-2 px-5 py-2 bg-[var(--accent)] text-white rounded-[8px] text-[13px] font-medium hover:opacity-90 transition-opacity"
                            >
                                Next
                            </button>
                        ) : (
                            <button
                                onClick={handleSubmit}
                                disabled={loading}
                                className="inline-flex items-center gap-2 px-5 py-2 bg-[var(--accent)] text-white rounded-[8px] text-[13px] font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                            >
                                {loading && <Loader2 size={14} className="animate-spin" />}
                                {employee ? "Save Changes" : "Add Employee"}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}

// ─── Document Types Config ────────────────────────────────────────────────────

const DOC_TYPE_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
    AADHAAR: { label: "Aadhaar", color: "#1d4ed8", bg: "#dbeafe" },
    PAN: { label: "PAN", color: "#b45309", bg: "#fef3c7" },
    RESUME: { label: "Resume", color: "#7c3aed", bg: "#ede9fe" },
    PHOTO: { label: "Photo", color: "#15803d", bg: "#dcfce7" },
    CERTIFICATE: { label: "Certificate", color: "#0f766e", bg: "#ccfbf1" },
    BANK_PROOF: { label: "Bank Proof", color: "#0369a1", bg: "#e0f2fe" },
    OFFER_LETTER: { label: "Offer Letter", color: "#9333ea", bg: "#f3e8ff" },
    OTHER: { label: "Other", color: "#6b7280", bg: "#f3f4f6" },
}

const DOC_STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
    PENDING: { label: "Pending", color: "#92400e", bg: "#fffbeb", border: "#fde68a" },
    VERIFIED: { label: "Verified", color: "#14532d", bg: "#dcfce7", border: "#86efac" },
    REJECTED: { label: "Rejected", color: "#991b1b", bg: "#fef2f2", border: "#fecaca" },
}

type EmployeeDocument = {
    id: string
    employeeId: string
    type: string
    fileName: string
    fileUrl: string
    status: string
    rejectionReason?: string | null
    verifiedBy?: string | null
    uploadedAt: string
}

// ─── Employee Detail Drawer ────────────────────────────────────────────────────

function EmployeeDrawer({
    employee, onClose, onEdit, onStatusChange, isAdmin,
}: {
    employee: Employee | null
    onClose: () => void
    onEdit: (e: Employee) => void
    onStatusChange: (id: string, status: string) => void
    isAdmin: boolean
}) {
    const [activeTab, setActiveTab] = useState<"personal" | "employment">("personal")
    const [detail, setDetail] = useState<Record<string, unknown> | null>(null)
    const [loadingDetail, setLoadingDetail] = useState(false)
    const [statusMenuOpen, setStatusMenuOpen] = useState(false)
    const statusRef = useRef<HTMLDivElement>(null)

    // Documents tab state
    const [documents, setDocuments] = useState<EmployeeDocument[]>([])
    const [docsLoading, setDocsLoading] = useState(false)
    const [showUploadForm, setShowUploadForm] = useState(false)
    const [uploadForm, setUploadForm] = useState({ type: "RESUME", fileName: "", fileUrl: "" })
    const [uploadSaving, setUploadSaving] = useState(false)
    const [actionLoading, setActionLoading] = useState<string | null>(null)
    const adminFileRef = useRef<HTMLInputElement | null>(null)

    const handleAdminFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = () => {
            setUploadForm(f => ({ ...f, fileName: file.name, fileUrl: reader.result as string }))
        }
        reader.readAsDataURL(file)
    }

    const downloadDoc = (fileUrl: string, fileName: string) => {
        const a = document.createElement("a")
        a.href = fileUrl
        a.download = fileName
        a.target = "_blank"
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
    }

    const fetchDocuments = async (empId: string) => {
        setDocsLoading(true)
        try {
            const r = await fetch(`/api/employees/${empId}/documents`)
            if (r.ok) setDocuments(await r.json())
        } catch { /* ignore */ }
        finally { setDocsLoading(false) }
    }

    const handleVerify = async (docId: string) => {
        if (!employee) return
        setActionLoading(docId + "_verify")
        try {
            const r = await fetch(`/api/employees/${employee.id}/documents/${docId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "VERIFIED" }),
            })
            if (r.ok) { toast.success("Document verified"); fetchDocuments(employee.id) }
            else toast.error("Failed to verify")
        } catch { toast.error("Failed to verify") }
        finally { setActionLoading(null) }
    }

    const handleReject = async (docId: string) => {
        if (!employee) return
        const reason = prompt("Rejection reason (required):")
        if (!reason?.trim()) return
        setActionLoading(docId + "_reject")
        try {
            const r = await fetch(`/api/employees/${employee.id}/documents/${docId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "REJECTED", rejectionReason: reason.trim() }),
            })
            if (r.ok) { toast.success("Document rejected"); fetchDocuments(employee.id) }
            else toast.error("Failed to reject")
        } catch { toast.error("Failed to reject") }
        finally { setActionLoading(null) }
    }

    const handleUpload = async () => {
        if (!employee) return
        if (!uploadForm.fileUrl.trim()) {
            toast.error("Please select a file first")
            return
        }
        setUploadSaving(true)
        try {
            const r = await fetch(`/api/employees/${employee.id}/documents`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(uploadForm),
            })
            if (r.ok) {
                toast.success("Document uploaded")
                setShowUploadForm(false)
                setUploadForm({ type: "RESUME", fileName: "", fileUrl: "" })
                fetchDocuments(employee.id)
            } else {
                toast.error(await r.text())
            }
        } catch { toast.error("Failed to upload") }
        finally { setUploadSaving(false) }
    }

    useEffect(() => {
        function handleOutside(e: MouseEvent) {
            if (statusRef.current && !statusRef.current.contains(e.target as Node)) {
                setStatusMenuOpen(false)
            }
        }
        document.addEventListener("mousedown", handleOutside)
        return () => document.removeEventListener("mousedown", handleOutside)
    }, [])

    useEffect(() => {
        if (employee) {
            setLoadingDetail(true)
            setActiveTab("personal")
            setDetail(null)
            setDocuments([])
            setShowUploadForm(false)
            fetch(`/api/employees/${employee.id}`)
                .then(r => r.json())
                .then(setDetail)
                .catch(() => setDetail(null))
                .finally(() => setLoadingDetail(false))
        }
    }, [employee])

    if (!employee) return null

    const status = STATUS_CONFIG[employee.status] || STATUS_CONFIG.ACTIVE
    const emp = (detail as Employee | null) || employee

    const tabCls = (t: string) =>
        `px-3 py-3 text-[12px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${activeTab === t
            ? "border-[var(--accent)] text-[var(--accent-text)]"
            : "border-transparent text-[var(--text3)] hover:text-[var(--text)]"
        }`

    return (
        <div className="fixed inset-0 z-50 flex">
            <div className="flex-1 bg-black/40" onClick={onClose} />
            <div className="w-full max-w-[480px] bg-white h-full overflow-hidden flex flex-col shadow-2xl border-l border-[var(--border)]">
                {/* Header */}
                <div className="px-5 pt-5 pb-4 border-b border-[var(--border)]">
                    <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-3">
                            <Avatar firstName={employee.firstName} lastName={employee.lastName} photo={employee.photo} size={52} />
                            <div>
                                <h3 className="text-[16px] font-semibold text-[var(--text)]">
                                    {employee.firstName} {employee.lastName}
                                </h3>
                                <p className="text-[12px] font-mono text-[var(--accent-text)] mt-0.5">{employee.employeeId}</p>
                                {employee.designation && (
                                    <p className="text-[12px] text-[var(--text3)] mt-0.5">{employee.designation}</p>
                                )}
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span
                                style={{ color: status.color, background: status.bg, borderColor: status.border }}
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap"
                            >
                                {status.label}
                            </span>
                            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--surface2)] text-[var(--text3)] transition-colors">
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    {/* Quick Stats */}
                    <div className="grid grid-cols-2 gap-2">
                        {[
                            { icon: <Building2 size={12} />, label: "Department", value: employee.department?.name || "—" },
                            { icon: <Briefcase size={12} />, label: "Designation", value: employee.designation || "—" },
                            {
                                icon: <Calendar size={12} />,
                                label: "Joined",
                                value: employee.dateOfJoining ? format(new Date(employee.dateOfJoining), "dd MMM yyyy") : "—"
                            },
                            { icon: <IndianRupee size={12} />, label: "Monthly Salary", value: employee.basicSalary ? `₹${Number(employee.basicSalary).toLocaleString()}/mo` : "—" },
                        ].map(s => (
                            <div key={s.label} className="flex items-center gap-1.5 bg-[var(--surface2)]/40 rounded-[8px] px-2.5 py-2 border border-[var(--border)]">
                                <span className="text-[var(--text3)]">{s.icon}</span>
                                <div className="min-w-0">
                                    <p className="text-[9.5px] text-[var(--text3)] font-medium uppercase tracking-[0.3px]">{s.label}</p>
                                    <p className="text-[11.5px] text-[var(--text)] font-semibold truncate">{s.value}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-[var(--border)] px-5 overflow-x-auto">
                    {(["personal", "employment"] as const).map(t => (
                        <button key={t} onClick={() => setActiveTab(t)} className={tabCls(t)}>
                            {t === "personal" ? "Personal" : "Employment"}
                        </button>
                    ))}
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-5">
                    {loadingDetail ? (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
                        </div>
                    ) : activeTab === "personal" ? (
                        <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                                <InfoItem label="Date of Birth" value={emp.dateOfBirth ? format(new Date(emp.dateOfBirth), "dd MMM yyyy") : "—"} icon={<Calendar size={13} />} />
                                <InfoItem label="Gender" value={emp.gender || "—"} icon={<User size={13} />} />
                                <InfoItem label="Phone" value={emp.phone} icon={<Phone size={13} />} />
                                <InfoItem label="Alt. Phone" value={emp.alternatePhone || "—"} icon={<Phone size={13} />} />
                                <InfoItem label="Email" value={emp.email || "—"} icon={<Mail size={13} />} />
                                <InfoItem label="Aadhar" value={maskAadhar(emp.aadharNumber)} icon={<FileText size={13} />} />
                                <InfoItem label="PAN" value={maskPAN(emp.panNumber)} icon={<FileText size={13} />} />
                            </div>
                            {(emp.address || emp.city || emp.state) && (
                                <InfoItem
                                    label="Address"
                                    value={[emp.address, emp.city, emp.state, emp.pincode].filter(Boolean).join(", ")}
                                    icon={<MapPin size={13} />}
                                />
                            )}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <InfoItem
                                label="Date of Joining"
                                value={emp.dateOfJoining ? format(new Date(emp.dateOfJoining), "dd MMM yyyy") : "—"}
                                icon={<Calendar size={13} />}
                            />
                            <InfoItem
                                label="Monthly Salary"
                                value={emp.basicSalary ? `₹${Number(emp.basicSalary).toLocaleString()}/mo` : "—"}
                                icon={<IndianRupee size={13} />}
                            />
                            <InfoItem
                                label="Shift Timing"
                                value={(emp as any).shiftStart && (emp as any).shiftEnd
                                    ? `${shiftTimeLabel((emp as any).shiftStart, (emp as any).shiftEnd)} (${emp.shiftHours} hrs)`
                                    : emp.shiftHours ? `${emp.shiftHours} Hours` : "—"}
                                icon={<Briefcase size={13} />}
                            />
                            {emp.basicSalary && emp.shiftHours && (
                                <div className="p-3 rounded-[10px] bg-[var(--surface2)]/40 border border-[var(--border)]">
                                    <p className="text-[10.5px] text-[var(--text3)] font-medium uppercase tracking-[0.4px] mb-1.5">Rate Breakdown</p>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <p className="text-[10px] text-[var(--text3)]">Daily (÷{daysInMonth()})</p>
                                            <p className="text-[13px] font-semibold text-[var(--text)]">₹{dailyRateOf(Number(emp.basicSalary)).toFixed(0)}</p>
                                        </div>
                                        <div>
                                            <p className="text-[10px] text-[var(--text3)]">Hourly (÷{daysInMonth()}÷{emp.shiftHours}hr)</p>
                                            <p className="text-[13px] font-semibold text-[var(--text)]">₹{hourlyRateOf(Number(emp.basicSalary), Number(emp.shiftHours)).toFixed(2)}</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Action Footer */}
                <div className="px-5 py-4 border-t border-[var(--border)] flex items-center gap-2">
                    <button
                        onClick={() => onEdit(employee)}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-[var(--accent)] text-white rounded-[8px] text-[13px] font-medium hover:opacity-90 transition-opacity"
                    >
                        <Edit2 size={14} /> Edit Employee
                    </button>

                    <div className="relative" ref={statusRef}>
                        <button
                            onClick={() => setStatusMenuOpen(v => !v)}
                            className="inline-flex items-center gap-2 px-4 py-2 border border-[var(--border)] bg-white text-[var(--text)] rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface2)] transition-colors"
                        >
                            Change Status <ChevronDown size={13} />
                        </button>
                        {statusMenuOpen && (
                            <div className="absolute bottom-full mb-1 right-0 w-[180px] bg-white border border-[var(--border)] rounded-[10px] shadow-xl z-10 overflow-hidden py-1">
                                {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                                    <button
                                        key={k}
                                        onClick={() => {
                                            onStatusChange(employee.id, k)
                                            setStatusMenuOpen(false)
                                        }}
                                        className={`w-full text-left px-4 py-2 text-[13px] flex items-center gap-2 hover:bg-[var(--surface2)] transition-colors ${employee.status === k ? "font-semibold" : ""}`}
                                        style={{ color: v.color }}
                                    >
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: v.color }} />
                                        {v.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}

// ─── Row Actions Menu ─────────────────────────────────────────────────────────

function RowActions({
    emp,
    isAdmin,
    onView,
    onEdit,
    onTerminate,
    onReactivate,
    onDelete,
}: {
    emp: Employee
    isAdmin: boolean
    onView: () => void
    onEdit: () => void
    onTerminate: () => void
    onReactivate: () => void
    onDelete: () => void
}) {
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
    const btnRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (!pos) return
        function handler(e: MouseEvent) {
            const el = document.getElementById("row-actions-menu")
            if (el && !el.contains(e.target as Node) && e.target !== btnRef.current) setPos(null)
        }
        document.addEventListener("mousedown", handler)
        return () => document.removeEventListener("mousedown", handler)
    }, [pos])

    function toggle() {
        if (pos) { setPos(null); return }
        const rect = btnRef.current?.getBoundingClientRect()
        if (!rect) return
        setPos({ top: rect.bottom + 4, left: rect.right - 160 })
    }

    return (
        <>
            <button
                ref={btnRef}
                onClick={toggle}
                className="p-1.5 rounded-md hover:bg-[var(--surface2)] text-[var(--text3)] transition-colors"
            >
                <MoreVertical size={15} />
            </button>
            {pos && (
                <div
                    id="row-actions-menu"
                    style={{ position: "fixed", top: pos.top, left: pos.left, width: 160, zIndex: 9999 }}
                    className="bg-white border border-[var(--border)] rounded-[10px] shadow-xl py-1"
                >
                    <button onClick={() => { onView(); setPos(null) }} className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 hover:bg-[var(--surface2)] text-[var(--text2)] transition-colors">
                        <Eye size={14} /> View
                    </button>
                    <button onClick={() => { onEdit(); setPos(null) }} className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 hover:bg-[var(--surface2)] text-[var(--text2)] transition-colors">
                        <Edit2 size={14} /> Edit
                    </button>
                    {emp.status !== "TERMINATED" && emp.status !== "RESIGNED" && (
                        <button onClick={() => { onTerminate(); setPos(null) }} className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 hover:bg-[var(--surface2)] text-[#f59e0b] transition-colors">
                            <ShieldOff size={14} /> Terminate
                        </button>
                    )}
                    {emp.status !== "ACTIVE" && (
                        <button onClick={() => { onReactivate(); setPos(null) }} className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 hover:bg-[var(--surface2)] text-[#1a9e6e] transition-colors">
                            <ShieldCheck size={14} /> Activate
                        </button>
                    )}
                    {isAdmin && (
                        <button onClick={() => { onDelete(); setPos(null) }} className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 hover:bg-[#fef2f2] text-[#dc2626] font-semibold transition-colors border-t border-[var(--border)]">
                            <Trash2 size={14} /> Delete
                        </button>
                    )}
                </div>
            )}
        </>
    )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function EmployeesPage() {
    const { data: session, status } = useSession()
    const router = useRouter()
    const [employees, setEmployees] = useState<Employee[]>([])
    const [loading, setLoading] = useState(true)
    const [search, setSearch] = useState("")
    const [statusFilter, setStatusFilter] = useState("")
    const [deptFilter, setDeptFilter] = useState("")
    const [empTypeFilter, setEmpTypeFilter] = useState("")
    const [allDepts, setAllDepts] = useState<Department[]>([])
    const [showModal, setShowModal] = useState(false)
    const [editEmployee, setEditEmployee] = useState<Employee | null>(null)
    const [drawerEmployee, setDrawerEmployee] = useState<Employee | null>(null)
    const [showImportModal, setShowImportModal] = useState(false)
    const [importRows, setImportRows] = useState<Record<string, unknown>[]>([])
    const [importLoading, setImportLoading] = useState(false)
    const [importResult, setImportResult] = useState<{ imported: number; skipped: number; errors: { row: number; reason: string }[] } | null>(null)
    const importFileRef = useRef<HTMLInputElement>(null)

    const isAdmin = session?.user?.role === "ADMIN"

    useEffect(() => {
        if (status === "unauthenticated") router.push("/login")
        if (status === "authenticated" && session?.user?.role !== "ADMIN" && session?.user?.role !== "MANAGER") {
            router.push("/")
        }
    }, [status, session, router])

    // Fetch ALL employees once — filter client-side (instant, no API call per keystroke)
    const [allEmployees, setAllEmployees] = useState<Employee[]>([])

    const fetchEmployees = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch("/api/employees", { cache: "no-store" })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const data = await res.json()
            const list = Array.isArray(data) ? data : []
            setAllEmployees(list)
            setEmployees(list)
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error"
            toast.error(`Failed to load employees: ${msg}`)
        } finally {
            setLoading(false)
        }
    }, [])

    // Client-side filtering — instant, no network round-trip
    useEffect(() => {
        let filtered = allEmployees
        // Hide terminated/resigned staff by default so the list stays clean. They
        // are shown only when the "Terminated/Resigned" stat card is selected
        // (statusFilter === "LEFT"), so they can still be viewed/Activated.
        if (statusFilter === "LEFT") filtered = filtered.filter(e => e.status === "TERMINATED" || e.status === "RESIGNED")
        else if (statusFilter) filtered = filtered.filter(e => e.status === statusFilter)
        else filtered = filtered.filter(e => e.status !== "TERMINATED" && e.status !== "RESIGNED")
        if (deptFilter) filtered = filtered.filter(e => (e.department as { id: string } | null)?.id === deptFilter)
        if (empTypeFilter) filtered = filtered.filter(e => String(e.shiftHours) === empTypeFilter)
        if (search) {
            const q = search.toLowerCase()
            filtered = filtered.filter(e =>
                e.firstName?.toLowerCase().includes(q) ||
                e.lastName?.toLowerCase().includes(q) ||
                e.employeeId?.toLowerCase().includes(q) ||
                e.phone?.toLowerCase().includes(q) ||
                e.designation?.toLowerCase().includes(q)
            )
        }
        setEmployees(filtered)
    }, [search, statusFilter, deptFilter, empTypeFilter, allEmployees])

    useEffect(() => {
        if (status !== "unauthenticated") {
            fetchEmployees()
        }
    }, [status, fetchEmployees])

    useEffect(() => {
        fetch("/api/departments").then(r => r.json()).then(data => setAllDepts(Array.isArray(data) ? data : [])).catch(() => {})
    }, [])

    async function handleExport() {
        try {
            const res = await fetch("/api/employees/export")
            if (!res.ok) { toast.error("Export failed"); return }
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            a.download = `employees_export_${new Date().toISOString().split("T")[0]}.xlsx`
            document.body.appendChild(a)
            a.click()
            a.remove()
            URL.revokeObjectURL(url)
        } catch {
            toast.error("Export failed")
        }
    }

    function handleDownloadTemplate() {
        const wb = XLSX.utils.book_new()
        const ws = XLSX.utils.aoa_to_sheet([["First Name", "Last Name", "Phone", "Email", "Designation", "Employment Type", "Basic Salary", "City", "Date of Joining (YYYY-MM-DD)"]])
        XLSX.utils.book_append_sheet(wb, ws, "Employees")
        XLSX.writeFile(wb, "employees_template.xlsx")
    }

    function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = (ev) => {
            const arrayBuffer = ev.target?.result as ArrayBuffer
            const wb = XLSX.read(arrayBuffer, { type: "array" })
            const ws = wb.Sheets[wb.SheetNames[0]]
            const rawRows = XLSX.utils.sheet_to_json(ws) as Record<string, unknown>[]
            const normalized = rawRows.map(r => {
                const entry: Record<string, unknown> = {}
                for (const key of Object.keys(r)) {
                    const val = r[key]
                    const lk = key.toLowerCase().replace(/[\s()/-]/g, "")
                    if (lk === "firstname") entry.firstName = val
                    else if (lk === "lastname") entry.lastName = val
                    else if (lk === "phone") entry.phone = val
                    else if (lk === "email") entry.email = val
                    else if (lk === "designation") entry.designation = val
                    else if (lk === "employmenttype") entry.employmentType = val
                    else if (lk === "basicsalary") entry.basicSalary = val
                    else if (lk === "city") entry.city = val
                    else if (lk === "dateofjoiningyyyymmdd" || lk === "dateofjoining") entry.dateOfJoining = val
                }
                return entry
            })
            setImportRows(normalized)
            setImportResult(null)
        }
        reader.readAsArrayBuffer(file)
    }

    async function handleImportSubmit() {
        if (importRows.length === 0) return
        setImportLoading(true)
        try {
            const res = await fetch("/api/employees/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rows: importRows }),
            })
            const data = await res.json()
            setImportResult(data)
            if (data.imported > 0) {
                toast.success(`${data.imported} employee(s) imported`)
                fetchEmployees()
            }
        } catch {
            toast.error("Import failed")
        } finally {
            setImportLoading(false)
        }
    }

    const handleStatusChange = async (id: string, newStatus: string) => {
        try {
            const res = await fetch(`/api/employees/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: newStatus }),
            })
            if (!res.ok) throw new Error(await res.text())
            toast.success("Status updated")
            fetchEmployees()
            if (drawerEmployee?.id === id) {
                setDrawerEmployee(prev => prev ? { ...prev, status: newStatus } : null)
            }
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Failed to update status")
        }
    }

    const handleDelete = async (id: string) => {
        if (!confirm("Are you sure? This action cannot be undone.")) return
        try {
            const res = await fetch(`/api/employees/${id}`, { method: "DELETE" })
            if (!res.ok) throw new Error(await res.text())
            const data = await res.json()
            toast.success(data.softDeleted ? "Employee terminated (has records)" : "Employee deleted")
            fetchEmployees()
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Failed to delete")
        }
    }

    // Drop deleted rows from the table immediately, without waiting for the refetch
    const removeFromList = (ids: string[]) => {
        const gone = new Set(ids)
        setAllEmployees(prev => prev.filter(e => !gone.has(e.id)))
        setEmployees(prev => prev.filter(e => !gone.has(e.id)))
    }

    const handleHardDelete = async (id: string, name: string) => {
        if (!confirm(`DELETE "${name}"?\n\nEmployee list se hat jaayega. Attendance, leaves, payroll ka data safe rahega.`)) return
        try {
            const res = await fetch(`/api/employees/${id}`, { method: "DELETE" })
            if (!res.ok) throw new Error(await res.text())
            toast.success("Employee deleted")
            removeFromList([id])
            fetchEmployees()
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Failed to delete")
        }
    }

    // ── Multi-select & bulk delete ───────────────────────────────────────────
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
    const [bulkDeleting, setBulkDeleting] = useState(false)

    const toggleSelect = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id); else next.add(id)
            return next
        })
    }
    const allVisibleSelected = employees.length > 0 && employees.every(e => selectedIds.has(e.id))
    const toggleSelectAll = () => {
        setSelectedIds(prev => {
            if (employees.every(e => prev.has(e.id))) {
                const next = new Set(prev)
                employees.forEach(e => next.delete(e.id))
                return next
            }
            const next = new Set(prev)
            employees.forEach(e => next.add(e.id))
            return next
        })
    }
    const handleBulkDelete = async () => {
        const ids = Array.from(selectedIds)
        if (ids.length === 0) return
        if (!confirm(`DELETE ${ids.length} employee(s)?\n\nList se hat jaayenge. Attendance, leaves, payroll ka data safe rahega.`)) return
        setBulkDeleting(true)
        try {
            const res = await fetch("/api/employees/bulk-delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ids }),
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || "Failed")
            toast.success(data.message || "Deleted")
            setSelectedIds(new Set())
            removeFromList(ids)
            fetchEmployees()
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Bulk delete failed")
        } finally {
            setBulkDeleting(false)
        }
    }

    // Stats — counted from the full list so hiding terminated from the table
    // doesn't zero-out the counts.
    const total = allEmployees.filter(e => e.status !== "TERMINATED" && e.status !== "RESIGNED").length
    const active = allEmployees.filter(e => e.status === "ACTIVE").length
    const onLeave = allEmployees.filter(e => e.status === "ON_LEAVE").length
    const terminatedResigned = allEmployees.filter(e => e.status === "TERMINATED" || e.status === "RESIGNED").length


    return (
        <div className="space-y-4 md:space-y-5 p-4 lg:p-0">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-[26px] font-bold tracking-[-0.4px] text-[var(--text)]">Employees</h1>
                    <p className="text-[13.5px] text-[var(--text3)] mt-0.5">Manage your workforce</p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <button
                        onClick={() => {
                            const url = `${window.location.origin}/join`
                            navigator.clipboard?.writeText(url).then(
                                () => toast.success("Joining form link copied — share it with workers"),
                                () => { window.prompt("Copy this joining form link:", url) }
                            )
                        }}
                        title="Copy public Worker Joining Form link"
                        style={{ display: "flex", alignItems: "center", gap: "6px", height: "36px", padding: "0 14px", background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)", fontSize: "13px", fontWeight: 500, borderRadius: "8px", cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                        <Link2 size={15} />
                        Joining Link
                    </button>
                    <button
                        onClick={handleExport}
                        title="Export to Excel"
                        style={{ display: "flex", alignItems: "center", gap: "6px", height: "36px", padding: "0 14px", background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)", fontSize: "13px", fontWeight: 500, borderRadius: "8px", cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                        <Download size={15} />
                        Export
                    </button>
                    <button
                        onClick={() => { setShowImportModal(true); setImportRows([]); setImportResult(null); if (importFileRef.current) importFileRef.current.value = "" }}
                        title="Import from Excel"
                        style={{ display: "flex", alignItems: "center", gap: "6px", height: "36px", padding: "0 14px", background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)", fontSize: "13px", fontWeight: 500, borderRadius: "8px", cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                        <Upload size={15} />
                        Import
                    </button>
                    <button
                        onClick={() => { setEditEmployee(null); setShowModal(true) }}
                        className="inline-flex items-center gap-2 bg-[var(--accent)] text-white rounded-[12px] text-[13.5px] font-semibold px-4 py-2.5 hover:bg-[#0847c7] transition-colors shadow-sm"
                    >
                        <Plus size={16} /> Add Employee
                    </button>
                </div>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                    { label: "Total Employees", value: total, icon: <Users size={19} />, color: "#16a34a", bg: "#dcfce7", filter: "", sub: "All Locations" },
                    { label: "Active", value: active, icon: <CheckCircle size={19} />, color: "#16a34a", bg: "#dcfce7", filter: "ACTIVE", sub: total ? `${Math.round((active / total) * 100)}% of total` : "—" },
                    { label: "On Leave", value: onLeave, icon: <Clock size={19} />, color: "#f59e0b", bg: "#fef3c7", filter: "ON_LEAVE", sub: "Today" },
                    { label: "Terminated/Resigned", value: terminatedResigned, icon: <TrendingDown size={19} />, color: "#dc2626", bg: "#fee2e2", filter: "LEFT", sub: "This month" },
                ].map(stat => {
                    const selected = statusFilter === stat.filter
                    return (
                        <button
                            key={stat.label}
                            onClick={() => setStatusFilter(selected && stat.filter !== "" ? "" : stat.filter)}
                            className={`text-left bg-white border rounded-[16px] p-4 transition-all shadow-[0_2px_10px_rgba(80,80,170,0.05)] hover:shadow-md ${selected ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : "border-[var(--border)]"}`}
                        >
                            <div className="flex items-start gap-3">
                                <div style={{ background: stat.bg, color: stat.color }} className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0">
                                    {stat.icon}
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[12px] font-medium text-[var(--text2)] leading-tight truncate">{stat.label}</p>
                                    <p className="text-[24px] font-bold text-[var(--text)] leading-tight mt-0.5">{stat.value}</p>
                                </div>
                            </div>
                            <p className="text-[11.5px] mt-2" style={{ color: stat.filter === "ACTIVE" ? "#16a34a" : "var(--text3)" }}>{stat.sub}</p>
                        </button>
                    )
                })}
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                    <input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && fetchEmployees()}
                        placeholder="Search by name, ID, phone..."
                        className="w-full h-11 rounded-[14px] border border-[var(--border)] bg-white pl-10 pr-3 text-[13.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] transition-colors shadow-[0_2px_10px_rgba(80,80,170,0.05)]"
                    />
                </div>
                <select
                    value={empTypeFilter}
                    onChange={e => setEmpTypeFilter(e.target.value)}
                    className="h-11 rounded-[14px] border border-[var(--border)] bg-white px-3 text-[13px] font-medium text-[var(--text2)] outline-none focus:border-[var(--accent)] transition-colors shadow-[0_2px_10px_rgba(80,80,170,0.05)]"
                >
                    <option value="">All Shifts</option>
                    <option value="8">8 Hr (Gen Shift)</option>
                    <option value="10">10 Hr (Long Shift)</option>
                    <option value="12">12 Hr (Double Shift)</option>
                </select>
                <select
                    value={deptFilter}
                    onChange={e => setDeptFilter(e.target.value)}
                    className="h-11 rounded-[14px] border border-[var(--border)] bg-white px-3 text-[13px] font-medium text-[var(--text2)] outline-none focus:border-[var(--accent)] transition-colors shadow-[0_2px_10px_rgba(80,80,170,0.05)]"
                >
                    <option value="">All Departments</option>
                    {allDepts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
            </div>

            {/* Employee Table */}
            {loading ? (
                <>
                <div className="md:hidden space-y-2.5">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-[74px] bg-white border border-[var(--border)] rounded-[16px] animate-pulse" />
                    ))}
                </div>
                <div className="hidden md:block bg-white border border-[var(--border)] rounded-[16px] overflow-hidden">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-[var(--border)] bg-[var(--surface2)]/40">
                                {["Employee","Type","Phone","Joined","Monthly","Status","Actions"].map(h => (
                                    <th key={h} className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-5 py-3">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {Array.from({ length: 8 }).map((_, i) => (
                                <tr key={i} className="border-b border-[var(--border)] last:border-0">
                                    <td className="px-5 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className="h-9 w-9 rounded-full bg-[var(--surface2)] animate-pulse" />
                                            <div className="space-y-1.5">
                                                <div className="h-3 w-28 bg-[var(--surface2)] rounded animate-pulse" />
                                                <div className="h-2.5 w-16 bg-[var(--surface2)] rounded animate-pulse" />
                                            </div>
                                        </div>
                                    </td>
                                    {Array.from({ length: 5 }).map((_, j) => (
                                        <td key={j} className="px-4 py-3">
                                            <div className="h-3 w-20 bg-[var(--surface2)] rounded animate-pulse" />
                                        </td>
                                    ))}
                                    <td className="px-5 py-3 text-right">
                                        <div className="h-7 w-16 bg-[var(--surface2)] rounded-[6px] animate-pulse ml-auto" />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                </>
            ) : employees.length === 0 ? (
                <div className="flex min-h-[300px] flex-col items-center justify-center rounded-[16px] bg-white border border-dashed border-[var(--border)] shadow-sm">
                    <UserCheck size={36} className="text-[var(--text3)] mb-2" />
                    <h3 className="text-[15px] font-semibold text-[var(--text)]">No employees found</h3>
                    <p className="text-[13px] text-[var(--text3)] mt-1">Add your first employee to get started.</p>
                </div>
            ) : (
                <>
                {/* Mobile card list */}
                <div className="md:hidden space-y-2.5">
                    {employees.map(emp => {
                        const s = STATUS_CONFIG[emp.status] || STATUS_CONFIG.ACTIVE
                        const isLabour = (emp as any).employeeCategory === "LABOUR"
                        return (
                            <div key={emp.id}
                                className="bg-white border border-[var(--border)] rounded-[16px] px-3.5 py-3 shadow-[0_2px_10px_rgba(80,80,170,0.05)]">
                                <div className="flex items-center gap-3">
                                    <button onClick={() => setDrawerEmployee(emp)} className="shrink-0">
                                        <Avatar firstName={emp.firstName} lastName={emp.lastName} photo={emp.photo} size={44} />
                                    </button>
                                    <button onClick={() => setDrawerEmployee(emp)} className="min-w-0 flex-1 text-left">
                                        <p className="text-[14.5px] font-semibold text-[var(--text)] truncate">{emp.firstName} {emp.lastName}</p>
                                        <div className="flex items-center gap-1.5 mt-1">
                                            <span className="text-[12px] font-medium text-[var(--accent-text)]">{emp.employeeId}</span>
                                            <span className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold ${
                                                isLabour ? "bg-orange-50 text-orange-700" : "bg-blue-50 text-blue-700"
                                            }`}>
                                                {isLabour ? "Labour" : "Staff"}
                                            </span>
                                        </div>
                                    </button>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {emp.shiftHours && (
                                            <span className="flex items-center gap-1 text-[12px] text-[var(--text2)] font-medium">
                                                <Clock size={13} className="text-[var(--text3)]" /> {emp.shiftHours} hr
                                            </span>
                                        )}
                                        <span
                                            style={{ color: s.color, background: s.bg }}
                                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap"
                                        >
                                            {s.label}
                                        </span>
                                        <RowActions
                                            emp={emp}
                                            isAdmin={isAdmin}
                                            onView={() => setDrawerEmployee(emp)}
                                            onEdit={() => { setEditEmployee(emp); setShowModal(true) }}
                                            onTerminate={() => handleStatusChange(emp.id, "TERMINATED")}
                                            onReactivate={() => handleStatusChange(emp.id, "ACTIVE")}
                                            onDelete={() => handleHardDelete(emp.id, `${emp.firstName} ${emp.lastName}`)}
                                        />
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>

                <div className="hidden md:block bg-white border border-[var(--border)] rounded-[16px] overflow-hidden">
                    {isAdmin && selectedIds.size > 0 && (
                        <div className="flex items-center justify-between px-5 py-3 bg-[var(--accent-light)]/50 border-b border-[var(--border)]">
                            <span className="text-[13px] font-semibold text-[var(--text)]">
                                {selectedIds.size} selected
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setSelectedIds(new Set())}
                                    className="px-3 py-1.5 text-[12px] border border-[var(--border)] rounded-[7px] text-[var(--text2)] hover:bg-white"
                                >
                                    Clear
                                </button>
                                <button
                                    onClick={handleBulkDelete}
                                    disabled={bulkDeleting}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] bg-red-600 text-white rounded-[7px] hover:bg-red-700 disabled:opacity-50 font-medium"
                                >
                                    <Trash2 size={13} />
                                    {bulkDeleting ? "Deleting…" : `Delete ${selectedIds.size}`}
                                </button>
                            </div>
                        </div>
                    )}
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[880px]">
                            <thead>
                                <tr className="border-b border-[var(--border)] bg-[var(--surface2)]/40">
                                    {isAdmin && (
                                        <th className="px-4 py-3 w-10">
                                            <input
                                                type="checkbox"
                                                checked={allVisibleSelected}
                                                onChange={toggleSelectAll}
                                                className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                                            />
                                        </th>
                                    )}
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-5 py-3">Employee</th>
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Type</th>
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Phone</th>
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Joined</th>
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Shift Time</th>
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Shift Hrs</th>
                                    {isAdmin && (
                                        <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Monthly</th>
                                    )}
                                    <th className="text-left text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-4 py-3">Status</th>
                                    <th className="text-right text-[11px] font-semibold text-[var(--text3)] uppercase tracking-[0.5px] px-5 py-3">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {employees.map((emp, i) => {
                                    const s = STATUS_CONFIG[emp.status] || STATUS_CONFIG.ACTIVE
                                    return (
                                        <tr
                                            key={emp.id}
                                            className={`border-b border-[var(--border)] hover:bg-[var(--surface2)]/30 transition-colors ${i === employees.length - 1 ? "border-b-0" : ""} ${selectedIds.has(emp.id) ? "bg-[var(--accent-light)]/40" : ""}`}
                                        >
                                            {isAdmin && (
                                                <td className="px-4 py-3">
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedIds.has(emp.id)}
                                                        onChange={() => toggleSelect(emp.id)}
                                                        className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                                                    />
                                                </td>
                                            )}
                                            <td className="px-5 py-3">
                                                <div className="flex items-center gap-3">
                                                    <Avatar firstName={emp.firstName} lastName={emp.lastName} photo={emp.photo} size={36} />
                                                    <div>
                                                        <p className="text-[13px] font-semibold text-[var(--text)]">
                                                            {emp.firstName} {emp.lastName}
                                                        </p>
                                                        <p className="text-[11px] font-mono text-[var(--accent-text)]">{emp.employeeId}</p>
                                                        {(emp.department?.name || emp.designation) && (
                                                            <p className="text-[11px] text-[var(--text3)]">
                                                                {[emp.department?.name, emp.designation].filter(Boolean).join(" · ")}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${
                                                    (emp as any).employeeCategory === "LABOUR"
                                                        ? "bg-orange-50 text-orange-700 border border-orange-200"
                                                        : "bg-blue-50 text-blue-700 border border-blue-200"
                                                }`}>
                                                    {(emp as any).employeeCategory === "LABOUR" ? "🔧 Labour" : "👔 Staff"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-[13px] text-[var(--text2)]">{emp.phone}</td>
                                            <td className="px-4 py-3 text-[13px] text-[var(--text2)] whitespace-nowrap">
                                                {emp.dateOfJoining ? format(new Date(emp.dateOfJoining), "dd MMM yyyy") : "—"}
                                            </td>
                                            <td className="px-4 py-3 text-[13px] text-[var(--text2)] whitespace-nowrap">
                                                {(emp as any).shiftStart && (emp as any).shiftEnd
                                                    ? shiftTimeLabel((emp as any).shiftStart, (emp as any).shiftEnd)
                                                    : "—"}
                                            </td>
                                            <td className="px-4 py-3 text-[13px] text-[var(--text2)] whitespace-nowrap">
                                                {emp.shiftHours ? `${emp.shiftHours} hr` : "—"}
                                            </td>
                                            {isAdmin && (
                                                <td className="px-4 py-3 text-[13px] text-[var(--text2)] whitespace-nowrap">
                                                    {emp.basicSalary ? `₹${Number(emp.basicSalary).toLocaleString()}/mo` : "—"}
                                                </td>
                                            )}
                                            <td className="px-4 py-3">
                                                <span
                                                    style={{ color: s.color, background: s.bg, borderColor: s.border }}
                                                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap"
                                                >
                                                    {s.label}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3">
                                                <div className="flex items-center justify-end">
                                                    <RowActions
                                                        emp={emp}
                                                        isAdmin={isAdmin}
                                                        onView={() => setDrawerEmployee(emp)}
                                                        onEdit={() => { setEditEmployee(emp); setShowModal(true) }}
                                                        onTerminate={() => handleStatusChange(emp.id, "TERMINATED")}
                                                        onReactivate={() => handleStatusChange(emp.id, "ACTIVE")}
                                                        onDelete={() => handleHardDelete(emp.id, `${emp.firstName} ${emp.lastName}`)}
                                                    />
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
                </>
            )}

            {/* Modals */}
            <EmployeeModal
                open={showModal}
                onClose={() => { setShowModal(false); setEditEmployee(null) }}
                onSaved={fetchEmployees}
                employee={editEmployee}
            />
            <EmployeeDrawer
                employee={drawerEmployee}
                onClose={() => setDrawerEmployee(null)}
                onEdit={(e) => { setDrawerEmployee(null); setEditEmployee(e); setShowModal(true) }}
                onStatusChange={handleStatusChange}
                isAdmin={isAdmin}
            />

            {/* Import Modal */}
            {showImportModal && (
                <div style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.45)" }}>
                    <div style={{ background: "var(--surface)", borderRadius: "14px", width: "min(680px, 96vw)", maxHeight: "88vh", overflowY: "auto", padding: "24px", position: "relative" }}>
                        <button onClick={() => setShowImportModal(false)} style={{ position: "absolute", top: "14px", right: "14px", background: "none", border: "none", cursor: "pointer", color: "var(--text)" }}><X size={18} /></button>
                        <h2 style={{ fontSize: "16px", fontWeight: 600, marginBottom: "16px", color: "var(--text)" }}>Import Employees</h2>

                        <div style={{ display: "flex", gap: "10px", marginBottom: "16px", flexWrap: "wrap" }}>
                            <label style={{ display: "flex", alignItems: "center", gap: "7px", padding: "8px 14px", border: "1px solid var(--border)", borderRadius: "8px", cursor: "pointer", fontSize: "13px", color: "var(--text)", background: "var(--surface)" }}>
                                <Upload size={14} /> Choose File (.xlsx / .csv)
                                <input ref={importFileRef} type="file" accept=".xlsx,.csv" onChange={handleImportFile} style={{ display: "none" }} />
                            </label>
                            <button onClick={handleDownloadTemplate} style={{ display: "flex", alignItems: "center", gap: "7px", padding: "8px 14px", border: "1px solid var(--border)", borderRadius: "8px", cursor: "pointer", fontSize: "13px", color: "var(--text)", background: "var(--surface)" }}>
                                <Download size={14} /> Download Template
                            </button>
                        </div>

                        {importRows.length > 0 && !importResult && (
                            <>
                                <p style={{ fontSize: "12px", color: "var(--text3)", marginBottom: "8px" }}>Preview (first 5 rows of {importRows.length} total)</p>
                                <div style={{ overflowX: "auto", marginBottom: "16px" }}>
                                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                                        <thead>
                                            <tr style={{ background: "var(--surface)" }}>
                                                {["First Name", "Last Name", "Phone", "Designation"].map(h => (
                                                    <th key={h} style={{ padding: "6px 10px", textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text3)", fontWeight: 600 }}>{h}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {importRows.slice(0, 5).map((r, i) => (
                                                <tr key={i} style={{ borderBottom: "1px solid var(--border)" }}>
                                                    <td style={{ padding: "6px 10px", color: "var(--text)" }}>{String(r.firstName ?? "")}</td>
                                                    <td style={{ padding: "6px 10px", color: "var(--text)" }}>{String(r.lastName ?? "")}</td>
                                                    <td style={{ padding: "6px 10px", color: "var(--text)" }}>{String(r.phone ?? "")}</td>
                                                    <td style={{ padding: "6px 10px", color: "var(--text)" }}>{String(r.designation ?? "")}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <button
                                    onClick={handleImportSubmit}
                                    disabled={importLoading}
                                    style={{ display: "flex", alignItems: "center", gap: "7px", padding: "9px 18px", background: "var(--accent)", color: "#fff", border: "none", borderRadius: "8px", fontSize: "13px", fontWeight: 600, cursor: importLoading ? "not-allowed" : "pointer", opacity: importLoading ? 0.7 : 1 }}
                                >
                                    {importLoading && <Loader2 size={14} className="animate-spin" />}
                                    Import {importRows.length} rows
                                </button>
                            </>
                        )}

                        {importResult && (
                            <div style={{ padding: "14px 16px", borderRadius: "10px", background: importResult.imported > 0 ? "#e8f7f1" : "#fef2f2", border: `1px solid ${importResult.imported > 0 ? "#6ee7b7" : "#fecaca"}` }}>
                                <p style={{ fontSize: "14px", fontWeight: 600, color: importResult.imported > 0 ? "#047857" : "#dc2626", marginBottom: "4px" }}>
                                    ✓ {importResult.imported} imported, {importResult.skipped} skipped (duplicates / errors)
                                </p>
                                {importResult.errors.length > 0 && (
                                    <ul style={{ margin: "8px 0 0 0", padding: "0 0 0 16px", fontSize: "12px", color: "#6b7280" }}>
                                        {importResult.errors.slice(0, 5).map((e, i) => <li key={i}>Row {e.row}: {e.reason}</li>)}
                                        {importResult.errors.length > 5 && <li>…and {importResult.errors.length - 5} more</li>}
                                    </ul>
                                )}
                            </div>
                        )}

                        {importRows.length === 0 && !importResult && (
                            <p style={{ fontSize: "13px", color: "var(--text3)" }}>Select an .xlsx or .csv file to preview and import employees.</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
