/**
 * Punch IN / OUT for one attendance day, from its punch logs.
 * Pure (no DB) so the server and the attendance pages share one rule.
 *
 * Device punches carry no direction, so by TIME: first punch = IN, latest
 * later punch = OUT. A manual punch (added from the portal when someone forgot
 * to punch) overrides that side:
 *   IN  = manual IN  ?? first device punch
 *   OUT = manual OUT ?? latest device punch after IN
 */

export const MANUAL_IN = "MANUAL_IN"
export const MANUAL_OUT = "MANUAL_OUT"

export type PunchLike = { punchType?: string | null; punchTime: string | Date }

export function isManualPunch(p: PunchLike): boolean {
    return p.punchType === MANUAL_IN || p.punchType === MANUAL_OUT
}

export function resolveInOut(logs: PunchLike[] | null | undefined): { in: Date | null; out: Date | null } {
    const all = (logs ?? [])
        .map(p => ({ type: p.punchType ?? "", at: new Date(p.punchTime) }))
        .filter(p => !isNaN(+p.at))
    const manualIn = all.find(p => p.type === MANUAL_IN)?.at ?? null
    const manualOut = all.find(p => p.type === MANUAL_OUT)?.at ?? null
    const device = all.filter(p => p.type !== MANUAL_IN && p.type !== MANUAL_OUT)
        .map(p => p.at).sort((a, b) => +a - +b)

    const inAt = manualIn ?? device[0] ?? null
    const later = inAt ? device.filter(d => +d > +inAt) : []
    const outAt = manualOut ?? later[later.length - 1] ?? null
    return { in: inAt, out: outAt }
}

/** Hours between IN and OUT, 2 decimals (0 when either is missing). */
export function spanHours(inAt: Date | null, outAt: Date | null): number {
    if (!inAt || !outAt || +outAt <= +inAt) return 0
    return parseFloat(((+outAt - +inAt) / 3600000).toFixed(2))
}
