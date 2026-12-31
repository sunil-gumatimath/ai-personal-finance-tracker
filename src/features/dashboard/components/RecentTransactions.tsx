import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ArrowRight, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { usePreferences } from '@/hooks/usePreferences'
import { parseTransactionDate } from '@/lib/date-utils'
import { formatUserDate } from '@/lib/format-date'
import { toNumber } from '@/lib/number'
import type { Transaction } from '@/types'
import { Link } from 'react-router-dom'
import type { Insight } from '@/hooks/useAIInsights'

interface RecentTransactionsProps {
    transactions: Transaction[]
    anomalies?: Insight[]
    /** While the parent fetch is in flight — mirrors the loaded list layout. */
    isLoading?: boolean
}

// Keep in sync with the Dashboard's slice — the parent caps at 10.
const MAX_ROWS = 10

export function RecentTransactions({ transactions, anomalies = [], isLoading = false }: RecentTransactionsProps) {
    const { formatCurrency, preferences } = usePreferences()

    // Loading skeleton mirrors the flat hairline rows
    if (isLoading) {
        return (
            <div className="rounded-[10px] border border-border bg-card overflow-hidden" aria-busy="true">
                <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3.5 w-14" />
                </div>
                <div className="divide-y divide-border/60">
                    {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="flex items-center justify-between px-4 py-2.5">
                            <div className="flex items-center gap-3">
                                <Skeleton className="h-7 w-7 rounded-md" />
                                <div className="space-y-1.5">
                                    <Skeleton className="h-3.5 w-32" />
                                    <Skeleton className="h-2.5 w-20" />
                                </div>
                            </div>
                            <Skeleton className="h-3.5 w-16" />
                        </div>
                    ))}
                </div>
            </div>
        )
    }

    if (transactions.length === 0) {
        return (
            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
                    <h2 className="text-[13.5px] font-semibold">Recent Transactions</h2>
                </div>

                <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                    <div className="p-3 rounded-lg bg-muted mb-3">
                        <ArrowUpRight className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <h4 className="text-sm font-semibold">No transactions yet</h4>
                    <p className="mt-1 mb-4 text-xs text-muted-foreground max-w-[240px]">
                        Start tracking your finances by adding your first transaction.
                    </p>
                    <Button asChild size="sm" variant="outline">
                        <Link to="/transactions?action=new">
                            <Plus className="h-3.5 w-3.5" />
                            Add your first transaction
                        </Link>
                    </Button>
                </div>
            </div>
        )
    }

    const visibleTransactions = transactions.slice(0, MAX_ROWS)

    return (
        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
                <h2 className="text-[13.5px] font-semibold">Recent Transactions</h2>
                <Link
                    to="/transactions"
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors rounded-sm px-1 py-0.5"
                >
                    View all
                    <ArrowRight className="h-3 w-3" />
                </Link>
            </div>

            {/* Flat hairline-divided rows */}
            <div className="divide-y divide-border/60">
                {visibleTransactions.map((transaction) => {
                    const isAnomaly = anomalies.some(a => a.id === `anomaly-${transaction.id}`)
                    const isIncome = transaction.type === 'income'
                    const isTransfer = transaction.type === 'transfer'
                    const typeLabel = isIncome ? 'Income' : isTransfer ? 'Transfer' : 'Expense'
                    const signPrefix = isIncome ? '+' : isTransfer ? '⇄ ' : '-'

                    return (
                        <Link
                            key={transaction.id}
                            to="/transactions"
                            aria-label={`${typeLabel}: ${transaction.description || transaction.category?.name || 'Transaction'}, ${formatCurrency(Math.abs(toNumber(transaction.amount)))}`}
                            className={cn(
                                'group flex items-center justify-between gap-3 px-4 py-2.5 min-w-0 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                                isAnomaly && 'bg-destructive/[0.04]'
                            )}
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <div
                                    className={cn(
                                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
                                        isIncome
                                            ? 'bg-[var(--income)]/10 text-[var(--income)]'
                                            : 'bg-muted text-muted-foreground'
                                    )}
                                >
                                    {isIncome ? (
                                        <ArrowDownLeft className="h-3.5 w-3.5" />
                                    ) : isTransfer ? (
                                        <ArrowLeftRight className="h-3.5 w-3.5" />
                                    ) : (
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                    )}
                                </div>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <p className="text-[13.5px] font-medium truncate text-foreground">
                                            {transaction.description || transaction.category?.name || 'Transaction'}
                                        </p>
                                        {isAnomaly && (
                                            <Badge
                                                variant="destructive"
                                                className="h-4 shrink-0 px-1.5 text-[10px] font-semibold uppercase"
                                            >
                                                Anomaly
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate">
                                        <span>{formatUserDate(parseTransactionDate(transaction.date), preferences)}</span>
                                        {transaction.category && (
                                            <>
                                                <span aria-hidden="true">·</span>
                                                <span className="truncate">{transaction.category.name}</span>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <span
                                className={cn(
                                    'shrink-0 text-[13.5px] font-medium tabular-nums',
                                    isIncome ? 'text-[var(--income)]' : 'text-foreground'
                                )}
                            >
                                {signPrefix}
                                {formatCurrency(Math.abs(toNumber(transaction.amount)))}
                            </span>
                        </Link>
                    )
                })}
            </div>
        </div>
    )
}
