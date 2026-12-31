import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
    format,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    eachDayOfInterval,
    isSameMonth,
    isSameDay,
    addMonths,
    subMonths,
} from 'date-fns'
import {
    ChevronLeft,
    ChevronRight,
    ArrowUpRight,
    ArrowDownLeft,
    ArrowLeftRight,
    Info,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '@/components/ui/dialog'
import { ErrorState } from '@/components/system/ErrorState'
import { PageHeading } from '@/components/layout'
import { api } from '@/lib/api-client'
import { useAuth } from '@/contexts/AuthContext'
import { usePreferences } from '@/hooks/usePreferences'
import { cn } from '@/lib/utils'
import { parseTransactionDate } from '@/lib/date-utils'
import { formatCompactCurrency, toNumber } from '@/lib/number'
import { formatUserDate } from '@/lib/format-date'
import { currencyLocales } from '@/types/preferences'
import type { Transaction } from '@/types'

/** Mirrors Reports — the API caps results; beyond this we'd silently truncate. */
const CALENDAR_TX_LIMIT = 1000

/**
 * Locale-aware short weekday labels (Sun…Sat). Built from Intl so the header
 * follows the runtime locale instead of hardcoding English names. Anchored to
 * UTC noon (not local midnight) so a positive UTC offset can't shift the
 * formatted name to the next day; 2023-01-01 was a Sunday, matching the
 * grid's column order.
 */
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" })
const WEEKDAY_LABELS = Array.from({ length: 7 }, (_, i) =>
    weekdayFormatter.format(new Date(Date.UTC(2023, 0, 1 + i, 12))),
)

export function Calendar() {
    const { user } = useAuth()
    const { formatCurrency, preferences } = usePreferences()
    // Compact amounts are locale-sensitive (EUR groups as 1.234 in de-DE), so
    // the locale has to be threaded through — omitting it fell back to en-US
    // and made the same cell format differently above/below the sm breakpoint.
    const locale = currencyLocales[preferences.currency] || 'en-US'
    const formatDate = useCallback(
        (date: Date) => formatUserDate(date, preferences),
        [preferences],
    )
    const [currentDate, setCurrentDate] = useState(new Date())
    const [transactions, setTransactions] = useState<Transaction[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(false)
    const [truncated, setTruncated] = useState(false)
    const [selectedDate, setSelectedDate] = useState<Date | null>(null)
    const [isDialogOpen, setIsDialogOpen] = useState(false)
    const requestSeq = useRef(0)

    const fetchTransactions = useCallback(async () => {
        const requestId = ++requestSeq.current
        if (!user) {
            setLoading(false)
            return
        }

        setError(false)

        const start = startOfWeek(startOfMonth(currentDate))
        const end = endOfWeek(endOfMonth(currentDate))

        // Format dates as YYYY-MM-DD to avoid timezone issues with PostgreSQL DATE type
        const formatDateStr = (date: Date): string => {
            const year = date.getFullYear()
            const month = String(date.getMonth() + 1).padStart(2, '0')
            const day = String(date.getDate()).padStart(2, '0')
            return `${year}-${month}-${day}`
        }

        try {
            const endStr = formatDateStr(end)
            const res = await api.transactions.list({
                since: formatDateStr(start),
                until: endStr,
                limit: CALENDAR_TX_LIMIT,
            })
            if (requestId !== requestSeq.current) return
            const rows = (res.transactions || []) as Transaction[]
            // The API now bounds the query to the displayed month, so the
            // LIMIT applies to this window rather than to all history after
            // the month start. Use the server's flag instead of inferring
            // truncation from the row count (wrong at the exact boundary).
            setTransactions(rows)
            setTruncated(res.truncated === true)
        } catch (err) {
            if (requestId !== requestSeq.current) return
            console.error('Error fetching transactions:', err)
            // A silent failure used to render an empty-looking month.
            toast.error('Failed to load calendar transactions')
            setError(true)
        } finally {
            if (requestId === requestSeq.current) setLoading(false)
        }
    }, [user, currentDate])

    useEffect(() => {
        fetchTransactions()
    }, [fetchTransactions])

    const { calendarGrid } = useMemo(() => {
        const monthStart = startOfMonth(currentDate)
        const monthEnd = endOfMonth(monthStart)
        const startDate = startOfWeek(monthStart)
        const endDate = endOfWeek(monthEnd)

        const daysInMonth = eachDayOfInterval({ start: startDate, end: endDate })

        // Index transactions by YYYY-MM-DD once so building the grid is O(N + days).
        const byDate = new Map<string, Transaction[]>()
        for (const t of transactions) {
            const key = format(parseTransactionDate(t.date), 'yyyy-MM-dd')
            const bucket = byDate.get(key)
            if (bucket) bucket.push(t)
            else byDate.set(key, [t])
        }

        const grid = daysInMonth.map(day => {
            const dayTransactions = byDate.get(format(day, 'yyyy-MM-dd')) ?? []

            const income = dayTransactions
                .filter(t => t.type === 'income')
                .reduce((sum, t) => sum + toNumber(t.amount), 0)

            const expense = dayTransactions
                .filter(t => t.type === 'expense')
                .reduce((sum, t) => sum + toNumber(t.amount), 0)

            return {
                date: day,
                transactions: dayTransactions,
                summary: { income, expense }
            }
        })

        return { days: daysInMonth, calendarGrid: grid }
    }, [currentDate, transactions])

    const nextMonth = () => setCurrentDate(addMonths(currentDate, 1))
    const prevMonth = () => setCurrentDate(subMonths(currentDate, 1))
    const resetToToday = () => setCurrentDate(new Date())

    const handleDayClick = (dayData: typeof calendarGrid[0]) => {
        if (dayData.transactions.length > 0) {
            setSelectedDate(dayData.date)
            setIsDialogOpen(true)
        }
    }

    const today = new Date()
    const selectedDayData = selectedDate
        ? calendarGrid.find(d => isSameDay(d.date, selectedDate))
        : null

    if (loading) {
        return (
            <div className="space-y-6">
                {/* Header skeleton */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-2">
                        <Skeleton className="h-9 w-48" />
                        <Skeleton className="h-5 w-72 max-w-full" />
                    </div>
                    <Skeleton className="h-10 w-64 max-w-full" />
                </div>
                {/* Weekday header + 7×6 grid skeleton */}
                <div className="rounded-xl border border-border/50 bg-card/50 overflow-hidden">
                    <Skeleton className="h-10 w-full rounded-none" />
                    <div className="grid grid-cols-7">
                        {[...Array(42)].map((_, i) => (
                            <Skeleton
                                key={i}
                                className="h-[100px] w-full rounded-none border-b border-r border-border/30"
                            />
                        ))}
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <PageHeading
                    path="/calendar"
                    actions={
                        <>
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="Previous month"
                                onClick={prevMonth}
                                className="h-9 w-9"
                            >
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            {/* Announced when month navigation changes it */}
                            <div className="min-w-[140px] text-center font-medium" aria-live="polite">
                                {new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(currentDate)}
                            </div>
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="Next month"
                                onClick={nextMonth}
                                className="h-9 w-9"
                            >
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={resetToToday}
                                className="h-9 active:scale-[0.98] transition-transform duration-150 ease-out"
                            >
                                Today
                            </Button>
                        </>
                    }
            />

            {error && (
                <ErrorState
                    title="Couldn't load this month"
                    message="Some transactions may be missing from the calendar. Check your connection and try again."
                    onRetry={fetchTransactions}
                />
            )}

            {!error && truncated && (
                <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Showing the {CALENDAR_TX_LIMIT.toLocaleString(locale)} most recent
                    transactions — earlier days in this month may be incomplete.
                </div>
            )}

            <div className="surface overflow-hidden">
                <div className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs font-semibold leading-6 text-muted-foreground lg:text-sm">
                    {WEEKDAY_LABELS.map((label) => (
                        <div key={label} className="py-2">{label}</div>
                    ))}
                </div>
                <div className="grid grid-cols-7 text-sm">
                    {calendarGrid.map((day, idx) => {
                        const hasTransactions = day.transactions.length > 0
                        const isToday = isSameDay(day.date, today)
                        const isLastCol = (idx + 1) % 7 === 0
                        const isLastRow = idx >= calendarGrid.length - 7
                        return (
                            <div
                                key={day.date.toString()}
                                {...(hasTransactions
                                    ? {
                                          role: 'button' as const,
                                          tabIndex: 0,
                                          'aria-label': `View transactions for ${formatUserDate(day.date, preferences)}`,
                                          onClick: () => handleDayClick(day),
                                          onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                                              if (e.key === 'Enter' || e.key === ' ') {
                                                  e.preventDefault()
                                                  handleDayClick(day)
                                              }
                                          },
                                      }
                                    : {})}
                                className={cn(
                                    "relative min-h-[100px] min-w-0 overflow-hidden p-1.5 sm:p-2 transition-colors cursor-default",
                                    !isLastRow && "border-b",
                                    !isLastCol && "border-r",
                                    hasTransactions && "cursor-pointer hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                                    !isSameMonth(day.date, currentDate) && "bg-muted/20 text-muted-foreground",
                                    isToday && "ring-1 ring-primary ring-inset bg-primary/5 font-semibold",
                                )}
                            >
                                <span className={cn(
                                    "flex h-6 w-6 items-center justify-center rounded-full text-xs",
                                    isToday && "bg-primary text-primary-foreground"
                                )}>
                                    {format(day.date, 'd')}
                                </span>

                            <div className="mt-2 space-y-1 min-w-0">
                                {day.summary.income > 0 && (
                                    <div className="flex min-w-0 items-center gap-1 rounded bg-[var(--income)]/10 px-1 py-0.5 text-[10px] text-[var(--income)]">
                                        <ArrowDownLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        {/* Compact below sm so wide amounts stop clipping */}
                                        <span className="sm:hidden truncate tabular-nums">
                                            {formatCompactCurrency(day.summary.income, preferences.currency, locale, 1, preferences.hideBalances)}
                                        </span>
                                        <span className="hidden sm:inline truncate tabular-nums">
                                            {formatCurrency(day.summary.income)}
                                        </span>
                                    </div>
                                )}
                                {day.summary.expense > 0 && (
                                    <div className="flex min-w-0 items-center gap-1 rounded bg-[var(--expense)]/10 px-1 py-0.5 text-[10px] text-[var(--expense)]">
                                        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        <span className="sm:hidden truncate tabular-nums">
                                            {formatCompactCurrency(day.summary.expense, preferences.currency, locale, 1, preferences.hideBalances)}
                                        </span>
                                        <span className="hidden sm:inline truncate tabular-nums">
                                            {formatCurrency(day.summary.expense)}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                        )
                    })}
                </div>
            </div>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            Transactions for {selectedDate && formatDate(selectedDate)}
                        </DialogTitle>
                        <DialogDescription>
                            {selectedDayData?.transactions.length || 0} transactions found
                        </DialogDescription>
                    </DialogHeader>
                    <div className="mt-4 space-y-4 max-h-[60vh] overflow-y-auto pr-2">
                        {selectedDayData?.transactions.map((t) => (
                            <div key={t.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className={cn(
                                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                                        t.type === 'income'
                                            ? "bg-[var(--income)]/10 text-[var(--income)]"
                                            : t.type === 'expense'
                                                ? "bg-[var(--expense)]/10 text-[var(--expense)]"
                                                : "bg-muted text-muted-foreground"
                                    )}>
                                        {t.type === 'income' ? (
                                            <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                                        ) : t.type === 'expense' ? (
                                            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-medium truncate">{t.description || 'No description'}</div>
                                        <div className="text-xs text-muted-foreground truncate">
                                            {t.category?.name || 'Uncategorized'} • {t.account?.name}
                                        </div>
                                    </div>
                                </div>
                                <div className={cn(
                                    "shrink-0 font-semibold tabular-nums",
                                    t.type === 'income'
                                        ? "text-[var(--income)]"
                                        : t.type === 'expense'
                                            ? "text-[var(--expense)]"
                                            : "text-muted-foreground"
                                )}>
                                    {t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '⇄'}
                                    {formatCurrency(toNumber(t.amount))}
                                </div>
                            </div>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}
