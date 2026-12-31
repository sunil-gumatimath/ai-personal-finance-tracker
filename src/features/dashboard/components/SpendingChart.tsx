import { useState } from 'react'
import { Bar, BarChart, XAxis, YAxis, CartesianGrid } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePreferences } from '@/hooks/usePreferences'
import { ChartLine, Plus } from 'lucide-react'
import {
    type ChartConfig,
    ChartContainer,
    ChartTooltip,
} from '@/components/ui/chart'
import { cn } from '@/lib/utils'
import { formatCompactCurrency, formatPercent } from '@/lib/number'
import { currencyLocales } from '@/types/preferences'
import { Skeleton } from '@/components/ui/skeleton'
import { Link } from 'react-router-dom'

interface MonthlyTrend {
    month: string
    income: number
    expenses: number
}

interface SpendingChartProps {
    data: MonthlyTrend[]
    /** While the parent fetch is in flight — mirrors the loaded layout. */
    isLoading?: boolean
}

const chartConfig = {
    income: {
        label: 'Income',
        color: 'var(--income)',
    },
    expenses: {
        label: 'Expenses',
        color: 'var(--expense)',
    },
} satisfies ChartConfig

// Compact, currency-aware axis ticks (e.g. "$5k", "₹1.2L") using the user's locale.
// `hidden` threads the balance-privacy switch through to the axis; without it a
// chart leaked real amounts no matter what the user had toggled.
const makeTickFormatter =
    (currency: string, locale: string, hidden: boolean) =>
    (value: number): string =>
        formatCompactCurrency(value, currency, locale, 1, hidden)

// Custom Tooltip — hoisted out of the component body so it isn't recreated on
// every render (which forces Recharts to remount the tooltip layer).
interface TooltipEntry {
    dataKey?: string | number
    value?: number | string
}

interface CustomTooltipProps {
    active?: boolean
    payload?: TooltipEntry[]
    label?: string | number
    formatCurrency: (amount: number) => string
    showIncome: boolean
    showExpenses: boolean
    locale: string
}

const CustomTooltip = ({
    active,
    payload,
    label,
    formatCurrency,
    showIncome,
    showExpenses,
    locale,
}: CustomTooltipProps) => {
    if (!active || !payload || payload.length === 0) return null

    const income = Number(payload.find((p) => p.dataKey === 'income')?.value) || 0
    const expenses = Number(payload.find((p) => p.dataKey === 'expenses')?.value) || 0
    const net = income - expenses
    const monthSavingsRate = income > 0 ? (net / income) * 100 : 0

    return (
        <div className="bg-popover border border-border rounded-lg shadow-[var(--shadow-md)] p-2.5 min-w-[190px] flex flex-col gap-1.5 z-50">
            <div className="text-xs font-semibold text-muted-foreground border-b border-border pb-1.5 mb-0.5">
                {label} Overview
            </div>
            <div className="flex flex-col gap-1.5">
                {showIncome && (
                    <div className="flex items-center justify-between text-xs font-medium">
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                            <span className="h-2 w-2 rounded-full bg-[var(--income)]" />
                            Income
                        </div>
                        <span className="font-bold text-foreground font-mono tabular-nums">{formatCurrency(income)}</span>
                    </div>
                )}
                {showExpenses && (
                    <div className="flex items-center justify-between text-xs font-medium">
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                            <span className="h-2 w-2 rounded-full bg-[var(--expense)]" />
                            Expenses
                        </div>
                        <span className="font-bold text-foreground font-mono tabular-nums">{formatCurrency(expenses)}</span>
                    </div>
                )}
            </div>

            {(showIncome && showExpenses) && (
                <div className="border-t border-border pt-2 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-muted-foreground">Net Flow</span>
                        <span className={cn(
                            "font-mono font-bold tabular-nums",
                            net >= 0 ? "text-[var(--income)]" : "text-[var(--expense)]"
                        )}>
                            {net >= 0 ? '+' : ''}{formatCurrency(net)}
                        </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                        <span>Savings Rate</span>
                        <span className="tabular-nums">{formatPercent(monthSavingsRate >= 0 ? monthSavingsRate : 0, 0, locale)}</span>
                    </div>
                </div>
            )}
        </div>
    )
}

export function SpendingChart({ data, isLoading = false }: SpendingChartProps) {
    const { preferences, formatCurrency } = usePreferences()
    const [visibleSeries, setVisibleSeries] = useState({ income: true, expenses: true })

    const locale = currencyLocales[preferences.currency] || 'en-US'

    const toggleSeries = (series: 'income' | 'expenses') => {
        setVisibleSeries(prev => {
            // Prevent toggling both off to keep the chart meaningful
            if (series === 'income' && !prev.expenses && prev.income) return prev
            if (series === 'expenses' && !prev.income && prev.expenses) return prev
            return {
                ...prev,
                [series]: !prev[series]
            }
        })
    }

    const totalIncome = data.reduce((sum, item) => sum + item.income, 0)
    const totalExpenses = data.reduce((sum, item) => sum + item.expenses, 0)
    const netFlow = totalIncome - totalExpenses
    const savingsRate = totalIncome > 0 ? ((netFlow / totalIncome) * 100) : 0
    const hasNoData = totalIncome === 0 && totalExpenses === 0

    // Static accessible description — grouped bar chart for discrete monthly totals.
    const chartAriaLabel = 'Bar chart comparing monthly income and expenses over the last six months'

    return (
        <Card className="gap-0 py-0 overflow-hidden relative z-10">
            <CardHeader className="px-4 py-3 border-b border-border/70">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                        <CardTitle className="text-[13.5px] font-semibold">Income vs Expenses</CardTitle>
                        <span className="text-xs text-muted-foreground">6 months</span>
                    </div>
                    {!isLoading && (
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className={cn(
                                "font-medium tabular-nums",
                                netFlow >= 0 ? "text-[var(--income)]" : "text-[var(--expense)]"
                            )}>
                                Net {preferences.hideBalances ? '' : netFlow >= 0 ? '+' : '-'}{formatCurrency(Math.abs(netFlow))}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                                {formatPercent(savingsRate, 0, locale)} saved
                            </span>
                            <div className="inline-flex items-center rounded-md bg-muted p-0.5 gap-0.5">
                                <button
                                    type="button"
                                    onClick={() => toggleSeries('income')}
                                    aria-pressed={visibleSeries.income}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 h-[22px] px-2 rounded-[5px] text-xs font-medium transition-colors cursor-pointer",
                                        visibleSeries.income
                                            ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_var(--border)]"
                                            : "text-muted-foreground hover:text-foreground opacity-60"
                                    )}
                                >
                                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--income)]" />
                                    Income
                                </button>
                                <button
                                    type="button"
                                    onClick={() => toggleSeries('expenses')}
                                    aria-pressed={visibleSeries.expenses}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 h-[22px] px-2 rounded-[5px] text-xs font-medium transition-colors cursor-pointer",
                                        visibleSeries.expenses
                                            ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_var(--border)]"
                                            : "text-muted-foreground hover:text-foreground opacity-60"
                                    )}
                                >
                                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--expense)]" />
                                    Expenses
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </CardHeader>

            <CardContent className="p-4">
                {isLoading ? (
                    /* Loading skeleton mirrors the ~300px chart block */
                    <div className="h-[300px] w-full rounded-xl bg-muted/30 p-4 flex flex-col justify-end gap-2" aria-hidden="true">
                        <div className="flex h-full items-end gap-3">
                            {[45, 70, 55, 85, 60, 75].map((h, i) => (
                                <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
                            ))}
                        </div>
                    </div>
                ) : hasNoData ? (
                    /* Empty state: all-zero data is NOT a chart */
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                        <div className="mb-5 bg-muted/50 rounded-full p-6">
                            <ChartLine className="h-12 w-12 text-muted-foreground/60" />
                        </div>
                        <p className="text-sm font-medium mb-1">No activity in the last 6 months</p>
                        <p className="text-xs text-muted-foreground mb-4 max-w-[240px]">
                            Add a transaction to see your income and expenses charted here.
                        </p>
                        <Link
                            to="/transactions?action=new"
                            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-xs transition-colors duration-150 hover:bg-primary/90 active:scale-[0.98]"
                        >
                            <Plus className="h-4 w-4" />
                            Add your first transaction
                        </Link>
                    </div>
                ) : (
                    <ChartContainer
                        config={chartConfig}
                        className="aspect-auto h-[300px] w-full"
                        role="img"
                        aria-label={chartAriaLabel}
                    >
                        <BarChart
                            data={data}
                            margin={{ top: 16, right: 12, left: 4, bottom: 12 }}
                            barGap={4}
                            barCategoryGap="24%"
                        >
                            <CartesianGrid vertical={false} strokeDasharray="3 3" opacity={0.15} />
                            <XAxis
                                dataKey="month"
                                tickLine={false}
                                axisLine={false}
                                tickMargin={10}
                                tick={{ fill: 'var(--muted-foreground)', fontSize: 11, fontWeight: 500 }}
                            />
                            <YAxis
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={makeTickFormatter(preferences.currency, locale, preferences.hideBalances)}
                                tickMargin={10}
                                tick={{ fill: 'var(--muted-foreground)', fontSize: 11, fontWeight: 500 }}
                            />
                            <ChartTooltip
                                cursor={{ fill: 'var(--muted)', opacity: 0.25 }}
                                content={
                                    <CustomTooltip
                                        formatCurrency={formatCurrency}
                                        showIncome={visibleSeries.income}
                                        showExpenses={visibleSeries.expenses}
                                        locale={locale}
                                    />
                                }
                            />

                            {visibleSeries.income && (
                                <Bar
                                    dataKey="income"
                                    fill="var(--color-income)"
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={32}
                                />
                            )}
                            {visibleSeries.expenses && (
                                <Bar
                                    dataKey="expenses"
                                    fill="var(--color-expenses)"
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={32}
                                />
                            )}
                        </BarChart>
                    </ChartContainer>
                )}
            </CardContent>
        </Card>
    )
}
