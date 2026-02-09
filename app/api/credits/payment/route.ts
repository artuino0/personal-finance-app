import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
    try {
        const supabase = await createClient()

        // Verify user is authenticated
        const {
            data: { user },
            error: authError,
        } = await supabase.auth.getUser()

        if (authError || !user) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        // Parse request body
        const body = await request.json()
        const { creditId, amount, date, userId } = body

        // Verify the userId matches the authenticated user
        if (userId !== user.id) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        // Get the credit details
        const { data: credit, error: fetchError } = await supabase
            .from("credits")
            .select("*")
            .eq("id", creditId)
            .eq("user_id", userId)
            .single()

        if (fetchError || !credit) {
            console.error("[Credits Payment API] Fetch error:", fetchError)
            return NextResponse.json({ error: "Credit not found" }, { status: 404 })
        }

        // Calculate new remaining amount
        const currentRemaining = Number(credit.remaining_amount)
        const paymentAmount = Number(amount)
        const newRemaining = Math.max(0, currentRemaining - paymentAmount)

        // Calculate new paid installments
        const currentPaidInstallments = credit.paid_installments || 0
        const newPaidInstallments = currentPaidInstallments + 1

        // Calculate next due date (add 1 month to current due_date)
        let newDueDate = credit.due_date
        if (credit.due_date) {
            const currentDueDate = new Date(credit.due_date)
            const nextDueDate = new Date(currentDueDate)
            nextDueDate.setMonth(nextDueDate.getMonth() + 1)
            newDueDate = nextDueDate.toISOString().split('T')[0]
        }

        // Determine if credit is fully paid
        const newStatus = newRemaining === 0 ? "paid" : credit.status

        // Insert payment record
        const { error: paymentError } = await supabase
            .from("credit_payments")
            .insert({
                credit_id: creditId,
                user_id: userId,
                amount: paymentAmount,
                payment_date: date ? new Date(date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
            })

        if (paymentError) {
            console.error("[Credits Payment API] Payment insert error:", paymentError)
            return NextResponse.json({ error: "Failed to register payment", details: paymentError.message }, { status: 500 })
        }

        // Update credit with new values
        const { error: updateError } = await supabase
            .from("credits")
            .update({
                remaining_amount: newRemaining,
                paid_installments: newPaidInstallments,
                due_date: newDueDate,
                status: newStatus,
                updated_at: new Date().toISOString(),
            })
            .eq("id", creditId)
            .eq("user_id", userId)

        if (updateError) {
            console.error("[Credits Payment API] Credit update error:", updateError)
            return NextResponse.json({ error: "Failed to update credit", details: updateError.message }, { status: 500 })
        }

        return NextResponse.json({ 
            success: true, 
            newRemaining, 
            newPaidInstallments,
            newDueDate,
            status: newStatus 
        }, { status: 200 })
    } catch (error) {
        console.error("[Credits Payment API] Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
