import { useState, useEffect, useCallback } from 'react'
import { Loader2, Plus, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/system/ErrorState'
import { PageHeading } from '@/components/layout'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
import { ApiError } from '@/lib/errors'
import { useAuth } from '@/contexts/AuthContext'
import { usePreferences } from '@/hooks/usePreferences'
import { toNumber } from '@/lib/number'
import {
	budgetProgressPercent,
	budgetStatus,
	toMonthlyEquivalent,
} from '@/lib/budget-periods'
import { cn } from '@/lib/utils'
import type { Budget, Category } from '@/types'

// Monthly-equivalent multiplier and the shared overspend thresholds now live in
// `@/lib/budget-periods` so the Dashboard's health score, this page, and the
// server-side digest/notifications all aggregate mixed periods identically.

function capitalizePeriod(period: Budget['period']): string {
    return period.charAt(0).toUpperCase() + period.slice(1)
}

/** Threshold color for progress bars and % text, using money tokens. */
function getProgressColor(spent: number, limit: number): string {
    switch (budgetStatus(budgetProgressPercent(spent, limit))) {
        case 'over':
            return 'var(--expense)'
        case 'warning':
            return 'var(--color-amber-500)'
        default:
            return 'var(--income)'
    }
}

export function Budgets() {
    const { user } = useAuth()
    const { formatCurrency, preferences } = usePreferences()
    const [loading, setLoading] = useState(true)
    const [fetchError, setFetchError] = useState(false)
    const [budgets, setBudgets] = useState<Budget[]>([])
    const [categories, setCategories] = useState<Category[]>([])
    const [isDialogOpen, setIsDialogOpen] = useState(false)
    const [editingBudget, setEditingBudget] = useState<Budget | null>(null)
    const [budgetToDelete, setBudgetToDelete] = useState<Budget | null>(null)
    const [isSaving, setIsSaving] = useState(false)
    const [isDeleting, setIsDeleting] = useState(false)
    const [amountError, setAmountError] = useState<string | null>(null)
    const [formData, setFormData] = useState({
        category_id: '',
        amount: '',
        period: 'monthly' as 'weekly' | 'monthly' | 'yearly',
    })

    const fetchData = useCallback(async () => {
        if (!user) {
            setLoading(false)
            return
        }

        try {
            const [budgetsRes, categoriesRes] = await Promise.all([
                api.budgets.list(),
                api.categories.list('expense'),
            ])

            setBudgets((budgetsRes.budgets || []) as Budget[])
            setCategories((categoriesRes.categories || []) as Category[])
            setFetchError(false)
        } catch (error) {
            console.error('Error fetching data:', error)
            setFetchError(true)
        } finally {
            setLoading(false)
        }
    }, [user])

    useEffect(() => {
        fetchData()
    }, [fetchData])

    const handleRetry = useCallback(() => {
        setFetchError(false)
        setLoading(true)
        void fetchData()
    }, [fetchData])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!user || isSaving) return

        const amount = Number.parseFloat(formData.amount)
        if (!Number.isFinite(amount) || amount <= 0) {
            setAmountError('Enter an amount greater than 0.')
            return
        }
        if (!formData.category_id) {
            toast.error('Please select a category')
            return
        }

        setAmountError(null)
        setIsSaving(true)

        try {
            const baseData = {
                category_id: formData.category_id,
                amount,
                period: formData.period,
            }

            if (editingBudget) {
                // Never resend start_date on update. The backend derives the
                // spend window from max(periodStart, budget.start_date), so
                // overwriting it with the current month silently drops all
                // spend from earlier periods. The edit dialog has no
                // start-date field, so the stored value must be preserved.
                await api.budgets.update(editingBudget.id, baseData)
                toast.success('Budget updated successfully')
            } else {
                // Format date as YYYY-MM-DD to avoid timezone issues with PostgreSQL DATE type
                const now = new Date()
                const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
                const startDateStr = `${startOfMonth.getFullYear()}-${String(startOfMonth.getMonth() + 1).padStart(2, '0')}-01`
                await api.budgets.create({ ...baseData, start_date: startDateStr })
                toast.success('Budget created successfully')
            }

            resetForm()
            setIsDialogOpen(false) // keep the dialog open until the save resolves
            fetchData()
        } catch (error) {
            console.error('Error saving budget:', error)
            toast.error(
                error instanceof ApiError && error.message
                    ? error.message
                    : 'Failed to save budget',
            )
        } finally {
            setIsSaving(false)
        }
    }

    /** Confirm-and-execute delete; the alert dialog stays open until it resolves. */
    const handleDelete = async () => {
        if (!budgetToDelete) return
        setIsDeleting(true)
        try {
            await api.budgets.delete(budgetToDelete.id)
            toast.success('Budget deleted')
            fetchData()
        } catch (error) {
            console.error('Error deleting budget:', error)
            toast.error(
                error instanceof ApiError && error.message
                    ? error.message
                    : 'Failed to delete budget',
            )
        } finally {
            setIsDeleting(false)
            setBudgetToDelete(null)
        }
    }

    const resetForm = () => {
        setEditingBudget(null)
        setAmountError(null)
        setFormData({
            category_id: '',
            amount: '',
            period: 'monthly',
        })
    }

    if (loading) {
        return <BudgetsSkeleton />
    }

    if (fetchError) {
        return (
            <div className="py-8">
                <ErrorState
                    title="Couldn't load budgets"
                    message="We couldn't load your budgets and categories. Check your connection and try again."
                    onRetry={handleRetry}
                />
            </div>
        )
    }

    // Mixed periods can't be summed raw — normalize each to its monthly
    // equivalent first (weekly ×52/12, yearly ÷12), then aggregate.
    const totalBudget = budgets.reduce(
        (sum, b) => sum + toMonthlyEquivalent(toNumber(b.amount), b.period),
        0,
    )
    const totalSpent = budgets.reduce(
        (sum, b) => sum + toMonthlyEquivalent(toNumber(b.spent), b.period),
        0,
    )
    const periodCounts = budgets.reduce<Record<string, number>>((acc, b) => {
        acc[b.period] = (acc[b.period] ?? 0) + 1
        return acc
    }, {})
    const totalPct = budgetProgressPercent(totalSpent, totalBudget)

    return (
        <div className="space-y-6">
      {/* Header */}
      <PageHeading
        path="/budgets"
        actions={
          <Button
            onClick={() => {
              resetForm()
              setIsDialogOpen(true)
            }}
            className="w-full sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Create Budget
          </Button>
        }
      />

            {/* Overview Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 overflow-hidden rounded-[10px] border border-border bg-card [&>*+*]:border-t sm:[&>*+*]:border-t-0 sm:[&>*+*]:border-l [&>*]:border-border">
                <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] text-muted-foreground">Total Budget</span>
                        {budgets.length > 0 && (
                            <span className="text-xs text-muted-foreground truncate">
                                {(Object.keys(periodCounts) as Array<Budget['period']>)
                                    .map((period) => `${periodCounts[period]} ${capitalizePeriod(period)}`)
                                    .join(' · ')}
                            </span>
                        )}
                    </div>
                    <span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
                        {formatCurrency(totalBudget)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                        Normalized monthly total
                    </span>
                </div>

                <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
                    <span className="text-[12.5px] text-muted-foreground">Total Spent</span>
                    <span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
                        {formatCurrency(totalSpent)}
                    </span>
                    <span
                        className={cn(
                            "text-xs tabular-nums",
                            totalPct >= 100
                                ? "text-[var(--expense)]"
                                : totalPct >= 80
                                    ? "text-[var(--warning)]"
                                    : "text-[var(--income)]",
                        )}
                    >
                        {totalBudget > 0
                            ? `${Math.round(totalPct)}% of normalized limit`
                            : 'No budgets set'}
                    </span>
                </div>

                <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
                    {(() => {
                        const remaining = totalBudget - totalSpent
                        const isOver = remaining < 0
                        return (
                            <>
                                <span className="text-[12.5px] text-muted-foreground">Remaining</span>
                                <span
                                    className={cn(
                                        "block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] tabular-nums",
                                        isOver ? "text-[var(--expense)]" : "text-[var(--income)]",
                                    )}
                                >
                                    {!preferences.hideBalances && (isOver ? '-' : '+')}
                                    {formatCurrency(Math.abs(remaining))}
                                </span>
                                <span
                                    className={cn(
                                        "text-xs tabular-nums",
                                        isOver ? "text-[var(--expense)]" : "text-[var(--income)]",
                                    )}
                                >
                                    {isOver ? 'Over budget' : 'Under budget'}
                                    {totalBudget > 0 && ` (${isOver ? '' : '+'}${Math.round((remaining / totalBudget) * 100)}%)`}
                                </span>
                            </>
                        )
                    })()}
                </div>
            </div>

            {/* Budget Cards */}
            {budgets.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border bg-card">
                    <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-muted-foreground mb-3">
                            <Target className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <h3 className="text-sm font-semibold mb-1">No budgets yet</h3>
                        <p className="text-xs text-muted-foreground max-w-sm mb-4">
                            Create budgets to set spending limits for different categories and track your progress.
                        </p>
                        <Button
                            onClick={() => {
                                resetForm()
                                setIsDialogOpen(true)
                            }}
                        >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Create Your First Budget
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    {budgets.map((budget) => {
                        // DECIMAL fields may arrive as strings — normalize once
                        const spent = toNumber(budget.spent)
                        const limit = toNumber(budget.amount)
                        // TRUE percentage — never clamped for display.
                        const rawPercentage = budgetProgressPercent(spent, limit)
                        // The bar itself still caps at 100 so the indicator stays put.
                        const barPercentage = Math.min(Math.max(rawPercentage, 0), 100)
                        // Shared threshold, so this page and the AI digest cannot
                        // disagree at the boundary. It used to be a strict `>` here
                        // against `>=` server-side, so exactly 100% read as
                        // "On track" here and "over budget" in the digest.
                        const status = budgetStatus(rawPercentage)
                        const isOverBudget = status === 'over'
                        const isApproaching = status === 'warning'
                        const progressColor = getProgressColor(spent, limit)

                        return (
                            <div key={budget.id} className="group surface surface-hover p-4">
                                <div className="space-y-3.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="flex min-w-0 items-center gap-2 text-base font-bold tracking-tight">
                                            {budget.category?.color && (
                                                <span
                                                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                                                    style={{ backgroundColor: budget.category.color }}
                                                    aria-hidden="true"
                                                />
                                            )}
                                            <span className="truncate">
                                                {budget.category?.name || 'Unknown Category'}
                                            </span>
                                        </h3>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {isApproaching && (
                                                <Badge
                                                    variant="outline"
                                                    className="border-[var(--warning)]/40 bg-[var(--warning)]/10 text-[var(--warning)]"
                                                >
                                                    Approaching
                                                </Badge>
                                            )}
                                            <Badge variant={isOverBudget ? 'destructive' : 'secondary'}>
                                                {capitalizePeriod(budget.period)}
                                            </Badge>
                                        </div>
                                    </div>
                                    <p className="text-sm text-muted-foreground tabular-nums">
                                        {formatCurrency(spent)} of {formatCurrency(limit)}
                                    </p>
                                    <div className="space-y-2">
                                        <div className="flex justify-between text-sm">
                                            <span className="text-muted-foreground">Progress</span>
                                            <span
                                                className="font-medium tabular-nums"
                                                style={{ color: progressColor }}
                                            >
                                                {Math.round(rawPercentage)}%
                                            </span>
                                        </div>
                                        <Progress
                                            value={barPercentage}
                                            className="h-2"
                                            style={{ '--progress-color': progressColor } as React.CSSProperties}
                                        />
                                        {isOverBudget && (
                                            <p className="text-xs font-medium text-[var(--expense)]">
                                                Over by {formatCurrency(spent - limit)}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex justify-between text-sm">
                                        <span className="text-muted-foreground">Remaining</span>
                                        <span
                                            className={cn(
                                                'font-medium tabular-nums',
                                                isOverBudget
                                                    ? 'text-[var(--expense)]'
                                                    : 'text-[var(--income)]',
                                            )}
                                        >
                                            {isOverBudget ? '-' : '+'}
                                            {formatCurrency(Math.abs(limit - spent))}
                                        </span>
                                    </div>
                                    {/* Always visible but subdued; fully opaque on
                                        hover or keyboard focus within the card */}
                                    <div className="flex gap-2 opacity-60 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="flex-1"
                                            onClick={() => {
                                                setEditingBudget(budget)
                                                setAmountError(null)
                                                setFormData({
                                                    category_id: budget.category_id,
                                                    amount: budget.amount.toString(),
                                                    period: budget.period,
                                                })
                                                setIsDialogOpen(true)
                                            }}
                                        >
                                            Edit
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="flex-1 text-destructive hover:text-destructive"
                                            onClick={() => setBudgetToDelete(budget)}
                                        >
                                            Delete
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}

            {/* Add/Edit Dialog */}
            <Dialog
                open={isDialogOpen}
                onOpenChange={(open) => {
                    if (!isSaving) setIsDialogOpen(open)
                }}
            >
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>
                            {editingBudget ? 'Edit Budget' : 'Create Budget'}
                        </DialogTitle>
                        <DialogDescription>
                            {editingBudget
                                ? 'Update your budget settings.'
                                : 'Set a spending limit for a category.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="budget-category">Category</Label>
                            <Select
                                value={formData.category_id}
                                onValueChange={(value) => setFormData({ ...formData, category_id: value })}
                                required
                            >
                                <SelectTrigger id="budget-category" className="w-full">
                                    <SelectValue placeholder="Select category" />
                                </SelectTrigger>
                                <SelectContent>
                                    {categories.length === 0 ? (
                                        <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                                            No expense categories yet — create one in Categories first.
                                        </div>
                                    ) : (
                                        categories.map((category) => (
                                            <SelectItem key={category.id} value={category.id}>
                                                <span className="flex items-center gap-2">
                                                    {category.color && (
                                                        <span
                                                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                                                            style={{ backgroundColor: category.color }}
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                    {category.name}
                                                </span>
                                            </SelectItem>
                                        ))
                                    )}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="budget-amount">Budget Amount</Label>
                            <Input
                                id="budget-amount"
                                type="number"
                                step="0.01"
                                min="0.01"
                                inputMode="decimal"
                                placeholder="e.g. 500…"
                                value={formData.amount}
                                onChange={(e) => {
                                    setFormData({ ...formData, amount: e.target.value })
                                    if (amountError) setAmountError(null)
                                }}
                                required
                                aria-invalid={Boolean(amountError) || undefined}
                                aria-describedby={amountError ? 'budget-amount-error' : undefined}
                            />
                            {amountError && (
                                <p id="budget-amount-error" role="alert" className="text-xs text-destructive">
                                    {amountError}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="budget-period">Period</Label>
                            <Select
                                value={formData.period}
                                onValueChange={(value: 'weekly' | 'monthly' | 'yearly') =>
                                    setFormData({ ...formData, period: value })
                                }
                            >
                                <SelectTrigger id="budget-period" className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="weekly">Weekly</SelectItem>
                                    <SelectItem value="monthly">Monthly</SelectItem>
                                    <SelectItem value="yearly">Yearly</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSaving}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isSaving}>
                                {isSaving && (
                                    <Loader2
                                        className="mr-2 h-4 w-4 motion-safe:animate-spin"
                                        aria-hidden="true"
                                    />
                                )}
                                {editingBudget ? 'Update' : 'Create'} Budget
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Delete confirmation */}
            <AlertDialog
                open={budgetToDelete !== null}
                onOpenChange={(open) => {
                    if (!open && !isDeleting) setBudgetToDelete(null)
                }}
            >
                <AlertDialogContent className="sm:max-w-[425px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-destructive">
                            Delete Budget
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Delete the budget for{" "}
                            <strong>“{budgetToDelete?.category?.name || 'Unknown Category'}”</strong>?
                            This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2 sm:gap-2">
                        <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            disabled={isDeleting}
                            onClick={(e) => {
                                // Radix auto-closes on click; keep the dialog mounted so
                                // the pending state is actually visible until deletion resolves.
                                e.preventDefault()
                                void handleDelete()
                            }}
                        >
                            {isDeleting ? (
                                <>
                                    <Loader2
                                        className="mr-2 h-4 w-4 motion-safe:animate-spin"
                                        aria-hidden="true"
                                    />
                                    Deleting…
                                </>
                            ) : (
                                'Delete Budget'
                            )}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}

/** Loading skeleton shaped like the loaded page layout. */
function BudgetsSkeleton() {
    return (
        <div className="space-y-6 animate-in fade-in duration-200">
            {/* Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-2">
                    <Skeleton className="h-8 w-32" />
                    <Skeleton className="h-4 w-64" />
                </div>
                <Skeleton className="h-9 w-full rounded-md sm:w-36" />
            </div>

            {/* Overview cards */}
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-3">
                {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-44 rounded-xl" />
                ))}
            </div>

            {/* Budget cards grid */}
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-64 rounded-xl" />
                ))}
            </div>
        </div>
    )
}
