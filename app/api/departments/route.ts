import { getServerSession } from "next-auth"
import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { authOptions } from "@/lib/auth"
import { canAccessModule } from "@/lib/modules"

export async function GET(req: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return new NextResponse("Unauthorized", { status: 401 })

        const { searchParams } = new URL(req.url)
        const branchId = searchParams.get("branchId")

        const departments = await prisma.department.findMany({
            where: branchId ? { branchId } : undefined,
            include: {
                branch: { select: { id: true, name: true } },
                _count: { select: { employees: true } },
            },
            orderBy: { name: "asc" },
        })

        return NextResponse.json(departments)
    } catch (error) {
        console.error("[DEPARTMENTS_GET]", error)
        return new NextResponse("Internal Error", { status: 500 })
    }
}

export async function POST(req: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return new NextResponse("Unauthorized", { status: 401 })
        if (!canAccessModule(session.user, "employees")) {
            return new NextResponse("Forbidden", { status: 403 })
        }

        const body = await req.json()
        const { description, headId } = body
        const name = String(body.name || "").trim()
        if (!name) return new NextResponse("Department name is required", { status: 400 })

        // Same name already there → reuse it instead of a duplicate
        const dup = await prisma.department.findFirst({
            where: { name: { equals: name, mode: "insensitive" } },
            include: { branch: { select: { id: true, name: true } }, _count: { select: { employees: true } } },
        })
        if (dup) return NextResponse.json(dup)

        // Departments hang off a branch. The factory runs as one site, so when no
        // branch is given use the first one, creating "Main" (and its company) once.
        let branchId: string | undefined = body.branchId || undefined
        if (!branchId) {
            const branch = await prisma.branch.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } })
            if (branch) branchId = branch.id
            else {
                const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } })
                    ?? await prisma.company.create({ data: { name: "Falcon Plus", createdBy: session.user.id }, select: { id: true } })
                branchId = (await prisma.branch.create({ data: { name: "Main", companyId: company.id }, select: { id: true } })).id
            }
        }

        const department = await prisma.department.create({
            data: {
                name,
                branchId,
                description: description || null,
                headId: headId || null,
            },
            include: {
                branch: { select: { id: true, name: true } },
                _count: { select: { employees: true } },
            },
        })

        return NextResponse.json(department)
    } catch (error) {
        console.error("[DEPARTMENTS_POST]", error)
        return new NextResponse("Internal Error", { status: 500 })
    }
}
