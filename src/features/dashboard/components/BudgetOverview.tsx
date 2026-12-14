import { useState } from 'react'
import { Pie, PieChart, Cell, Sector, type TooltipProps } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePreferences } from '@/hooks/usePreferences'
import type { SpendingByCategory } from '@/types'
import {
    PieChartIcon,
    TrendingDown,
    TrendingUp,
    ArrowRight,
    Plus,
    Utensils,
    Lightbulb,
    Home,
    Film,
    Car,
    ShoppingBag,
    Heart,
    GraduationCap,
    Smartphone,
    Coffee,
    Bus,
    Plane,
    Gamepad2,
    Briefcase,
    HelpCircle
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import {
    type ChartConfig,
    ChartContainer,
    ChartTooltip,
} from '@/components/ui/chart'
import { formatPercent } from '@/lib/number'
import { currencyLocales } from '@/types/preferences'

interface BudgetOverviewProps {
    spendingByCategory: SpendingByCategory[]
    previousMonthData?: SpendingByCategory[]
    /** While the parent fetch is in flight — mirrors the loaded layout. */
    isLoading?: boolean
}

type ChartDatum = {
    category: string
    amount: number
    percentage: number
    fill: string
    isOther?: boolean
}

const MAX_DONUT_SLICES = 5

// Fallback palette cycles the shared chart tokens instead of hardcoded hex.
const FALLBACK_COLORS = [
    'var(--chart-1)',
    'var(--chart-2)',
    'var(--chart-3)',
    'var(--chart-4)',
    'var(--chart-5)',
]

// Custom helper to map categories to Lucide icons
const getCategoryIcon = (categoryName: string) => {
    const name = categoryName.toLowerCase();
    if (name.includes('food') || name.includes('dining') || name.includes('restaurant') || name.includes('eat') || name.includes('grocery')) return Utensils;
    if (name.includes('cafe') || name.includes('coffee') || name.includes('drink')) return Coffee;
    if (name.includes('utility') || name.includes('bill') || name.includes('electricity') || name.includes('water') || name.includes('power')) return Lightbulb;
    if (name.includes('rent') || name.includes('housing') || name.includes('home') || name.includes('house') || name.includes('mortgage')) return Home;
    if (name.includes('movie') || name.includes('entertainment') || name.includes('show') || name.includes('leisure')) return Film;
    if (name.includes('game') || name.includes('play')) return Gamepad2;
    if (name.includes('car') || name.includes('auto') || name.includes('gas') || name.includes('fuel')) return Car;
    if (name.includes('transit') || name.includes('bus') || name.includes('metro') || name.includes('subway') || name.includes('train')) return Bus;
    if (name.includes('travel') || name.includes('flight') || name.includes('plane') || name.includes('hotel')) return Plane;
    if (name.includes('shopping') || name.includes('store') || name.includes('cloth')) return ShoppingBag;
    if (name.includes('health') || name.includes('medical') || name.includes('doctor') || name.includes('pharmacy') || name.includes('fitness') || name.includes('gym')) return Heart;
    if (name.includes('education') || name.includes('school') || name.includes('book') || name.includes('course') || name.includes('class')) return GraduationCap;
    if (name.includes('phone') || name.includes('mobile') || name.includes('internet') || name.includes('wifi')) return Smartphone;
    if (name.includes('saving') || name.includes('invest') || name.includes('stock')) return TrendingUp;
    if (name.includes('work') || name.includes('office') || name.includes('job')) return Briefcase;

    return HelpCircle; // Fallback
}

// Custom tooltip component
type CustomTooltipProps = TooltipProps<number, string> & {
    formatCurrency: (amount: number) => string
    locale: string
}

const CustomTooltip = ({ active, payload, formatCurrency, locale }: CustomTooltipProps) => {
    if (active && payload && payload.length) {
        const data = payload[0]?.payload as ChartDatum
        return (
            <div className="bg-popover/95 backdrop-blur-sm border border-border rounded-lg shadow-xl p-3 min-w-[160px]">
                <div className="flex items-center gap-2 mb-2">
                    <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: data.fill }}
                    />
                    <span className="font-semibold text-sm">{data.category}</span>
                </div>
                <div className="space-y-1">
                    <div className="flex justify-between items-center">
                        <span className="text-xs text-muted-foreground">Amount</span>
                        <span className="font-semibold text-sm">{formatCurrency(data.amount)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                        <span className="text-xs text-muted-foreground">Share</span>
                        <span className="font-medium text-sm tabular-nums">{formatPercent(data.percentage, 1, locale)}</span>
                    </div>
                </div>
            </div>
        )
    }
    return null
}



// Custom active shape component for the Donut Chart
const renderActiveShape = (props: React.ComponentProps<typeof Sector>) => {
    const {
        cx,
        cy,
        innerRadius = 0,
        outerRadius = 0,
        startAngle = 0,
        endAngle = 0,
        fill,
    } = props;
    return (
        <g>
            {/* Glowing shadow background sector */}
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius}
                outerRadius={outerRadius + 4}
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
                opacity={0.15}
                style={{ filter: 'blur(4px)' }}
            />
            {/* Main active sector (slightly larger) */}
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius - 2}
                outerRadius={outerRadius + 4}
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
                stroke="var(--background)"
                strokeWidth={2}
            />
        </g>
    );
};

export function BudgetOverview({ spendingByCategory, previousMonthData, isLoading = false }: BudgetOverviewProps) {
    const { formatCurrency, preferences } = usePreferences()
    const locale = currencyLocales[preferences.currency] || 'en-US'
    // Hover highlights temporarily; a click/tap pins a slice until it is
    // clicked again — so touch users can select slices too.
    const [hoverIndex, setHoverIndex] = useState<number | null>(null)
    const [pinnedIndex, setPinnedIndex] = useState<number | null>(null)

    const togglePinned = (index: number) =>
        setPinnedIndex((prev) => (prev === index ? null : index))

    const activeIndex = pinnedIndex ?? hoverIndex

    const totalSpending = spendingByCategory.reduce((sum, cat) => sum + cat.amount, 0)

    // Get previous month spending for comparison
    const getPreviousMonthAmount = (category: string): number => {
        if (!previousMonthData) return 0
        const prevCat = previousMonthData.find(c => c.category === category)
        return prevCat?.amount || 0
    }

    // Calculate spending change for a category
    const getSpendingChange = (category: string, currentAmount: number): { percent: number; direction: 'up' | 'down' | 'same' } => {
        const prevAmount = getPreviousMonthAmount(category)
        if (prevAmount === 0) return { percent: 0, direction: 'same' }
        const change = ((currentAmount - prevAmount) / prevAmount) * 100
        return {
            percent: Math.abs(change),
            direction: change > 5 ? 'up' : change < -5 ? 'down' : 'same'
        }
    }

    // Prepare chart data: keep Top 5 categories and collapse the tail into
    // "Other" so the donut never degrades into unreadable slivers.
    const topSlices: ChartDatum[] = spendingByCategory
        .slice(0, MAX_DONUT_SLICES)
        .map((cat, index) => ({
            category: cat.category,
            amount: cat.amount,
            percentage: cat.percentage,
            fill: cat.color || FALLBACK_COLORS[index % FALLBACK_COLORS.length],
        }))

    const tailCategories = spendingByCategory.slice(MAX_DONUT_SLICES)
    const chartData: ChartDatum[] =
        tailCategories.length > 1
            ? [
                  ...topSlices,
                  {
                      category: `Other (${tailCategories.length})`,
                      amount: tailCategories.reduce((sum, c) => sum + c.amount, 0),
                      percentage: tailCategories.reduce((sum, c) => sum + c.percentage, 0),
                      fill: 'var(--muted-foreground)',
                      isOther: true,
                  },
              ]
            : spendingByCategory.map((cat, index) => ({
                  category: cat.category,
                  amount: cat.amount,
                  percentage: cat.percentage,
                  fill: cat.color || FALLBACK_COLORS[index % FALLBACK_COLORS.length],
              }))

    const chartConfig = {
        amount: { label: 'Amount' },
        ...chartData.reduce((acc, cat) => {
            acc[cat.category] = {
                label: cat.category,
                color: cat.fill,
            }
            return acc
        }, {} as ChartConfig)
    } satisfies ChartConfig

    // Loading skeleton mirrors the loaded donut + list layout
    if (isLoading) {
        return (
            <Card className="h-full flex flex-col gap-0 py-0 overflow-hidden" aria-busy="true">
                <CardHeader className="px-4 py-3 border-b border-border/70">
                    <div className="flex items-center justify-between">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-3.5 w-20" />
                    </div>
                </CardHeader>
                <CardContent className="flex-1 p-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-full items-center">
                        <Skeleton className="aspect-square max-h-[200px] w-full max-w-[200px] mx-auto rounded-full" />
                        <div className="space-y-2.5">
                            {[0, 1, 2].map((i) => (
                                <div key={i} className="flex items-center gap-3">
                                    <Skeleton className="h-7 w-7 rounded-md" />
                                    <div className="flex-1 space-y-1.5">
                                        <Skeleton className="h-3 w-3/4" />
                                        <Skeleton className="h-1.5 w-full" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </CardContent>
            </Card>
        )
    }

    // Empty state
    if (spendingByCategory.length === 0) {
        return (
            <Card className="h-full flex flex-col gap-0 py-0 overflow-hidden">
                <CardHeader className="px-4 py-3 border-b border-border/70">
                    <CardTitle className="text-[13.5px] font-semibold">
                        Spending Flow
                    </CardTitle>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col items-center justify-center py-10 px-4 text-center">
                    <div className="p-3 rounded-lg bg-muted mb-3">
                        <PieChartIcon className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <p className="text-sm font-semibold mb-1">No spending data yet</p>
                    <p className="text-xs text-muted-foreground mb-4 max-w-[220px]">
                        Start tracking your expenses to see your spending patterns visualized here.
                    </p>
                    <Button asChild size="sm" variant="outline">
                        <Link to="/transactions?action=new">
                            <Plus className="h-3.5 w-3.5" />
                            Add First Expense
                        </Link>
                    </Button>
                </CardContent>
            </Card>
        )
    }

    return (
        <Card aria-label="Spending by category breakdown" className="h-full flex flex-col gap-0 py-0 overflow-hidden">
            <CardHeader className="px-4 py-3 border-b border-border/70">
                <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-[13.5px] font-semibold">
                        Spending Flow
                    </CardTitle>
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {spendingByCategory.length} {spendingByCategory.length === 1 ? 'category' : 'categories'}
                    </span>
                </div>
            </CardHeader>
            <CardContent className="flex-1 p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-full items-center">
                    {/* Pie Chart Section */}
                    <div className="relative flex items-center justify-center w-full aspect-square max-h-[220px] mx-auto">
                        <ChartContainer
                            config={chartConfig}
                            className="w-full h-full"
                            role="img"
                            aria-label="Donut chart of spending split by category"
                        >
                            <PieChart>
                                <ChartTooltip
                                    content={<CustomTooltip formatCurrency={formatCurrency} locale={locale} />}
                                />
                                <Pie
                                    data={chartData}
                                    dataKey="amount"
                                    nameKey="category"
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={62}
                                    outerRadius={85}
                                    paddingAngle={2}
                                    activeIndex={activeIndex !== null ? activeIndex : undefined}
                                    activeShape={renderActiveShape}
                                    onMouseEnter={(_, index) => setHoverIndex(index)}
                                    onMouseLeave={() => setHoverIndex(null)}
                                    onClick={(_, index) => togglePinned(index)}
                                    animationBegin={0}
                                    animationDuration={600}
                                    animationEasing="ease-out"
                                >
                                    {chartData.map((entry, index) => (
                                        <Cell
                                            key={`cell-${index}`}
                                            fill={entry.fill}
                                            stroke="var(--background)"
                                            strokeWidth={2}
                                        />
                                    ))}
                                </Pie>
                            </PieChart>
                        </ChartContainer>

                        {/* Centered Donut Summary */}
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10 text-center p-4">
                            <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest max-w-[100px] truncate">
                                {activeIndex !== null ? chartData[activeIndex].category : "Total Spent"}
                            </span>
                            <span className="max-w-[106px] truncate text-base sm:text-lg font-extrabold tracking-tight mt-0.5 text-foreground tabular-nums">
                                {formatCurrency(activeIndex !== null ? chartData[activeIndex].amount : totalSpending)}
                            </span>
                            <span className="text-[9px] font-semibold text-muted-foreground/80 mt-0.5 tabular-nums">
                                {activeIndex !== null
                                    ? formatPercent(chartData[activeIndex].percentage, 1, locale)
                                    : "All Categories"}
                            </span>
                        </div>
                    </div>

                    {/* Category Legend Section — real buttons: click pins/unpins */}
                    <div className="flex flex-col justify-center space-y-2 py-1">
                        <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-1.5 px-1.5">
                            Category Breakdown
                        </div>
                        <div className="space-y-1.5 max-h-[220px] overflow-y-auto custom-scrollbar pr-1">
                            {chartData.map((cat, index) => {
                                const change = cat.isOther
                                    ? { percent: 0, direction: 'same' as const }
                                    : getSpendingChange(cat.category, cat.amount)
                                const color = cat.fill
                                const IconComponent = getCategoryIcon(cat.category)

                                return (
                                    <button
                                        key={cat.category}
                                        type="button"
                                        aria-pressed={pinnedIndex === index}
                                        onClick={() => togglePinned(index)}
                                        onMouseEnter={() => setHoverIndex(index)}
                                        onMouseLeave={() => setHoverIndex(null)}
                                        className={cn(
                                            "flex w-full items-center gap-3 p-2 rounded-xl border text-left transition-colors duration-150 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            activeIndex === index
                                                ? "bg-muted/60 border-border/50 shadow-xs"
                                                : "border-transparent hover:bg-muted/30"
                                        )}
                                    >
                                        {/* Icon indicator with tinted background */}
                                        <div
                                            className="relative flex shrink-0 items-center justify-center w-8 h-8 rounded-lg border"
                                            style={{
                                                backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                                                borderColor: `color-mix(in srgb, ${color} 25%, transparent)`,
                                                color: color
                                            }}
                                        >
                                            <IconComponent className="w-4 h-4" />
                                        </div>

                                        {/* Category info */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-semibold truncate text-foreground">
                                                    {cat.category}
                                                </span>
                                                <span className="text-xs font-bold tabular-nums text-foreground">
                                                    {formatCurrency(cat.amount)}
                                                </span>
                                            </div>

                                            {/* Progress bar */}
                                            <div className="flex items-center gap-2 mt-1">
                                                <div className="flex-1 h-1.5 bg-muted/40 rounded-full overflow-hidden border border-border/5">
                                                    <div
                                                        className={cn(
                                                            "h-full rounded-full transition-[width] duration-500 ease-[var(--ease-out-custom)]",
                                                            activeIndex === index ? "brightness-110" : ""
                                                        )}
                                                        style={{
                                                            width: `${cat.percentage}%`,
                                                            backgroundColor: color,
                                                            boxShadow: activeIndex === index
                                                                ? `0 0 12px color-mix(in srgb, ${color} 40%, transparent)`
                                                                : `0 0 6px color-mix(in srgb, ${color} 15%, transparent)`
                                                        }}
                                                    />
                                                </div>
                                                <span className="text-[10px] font-bold text-muted-foreground/75 tabular-nums w-10 text-right">
                                                    {formatPercent(cat.percentage, 0, locale)}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Trend indicator: icon + color pairing for colorblind users */}
                                        {change.direction !== 'same' && (
                                            <div className={cn(
                                                "flex shrink-0 items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap",
                                                change.direction === 'up'
                                                    ? "text-[var(--expense)] bg-[var(--expense)]/10 border-[var(--expense)]/20"
                                                    : "text-[var(--income)] bg-[var(--income)]/10 border-[var(--income)]/20"
                                            )}>
                                                {change.direction === 'up' ? (
                                                    <TrendingUp className="h-2.5 w-2.5" />
                                                ) : (
                                                    <TrendingDown className="h-2.5 w-2.5" />
                                                )}
                                                {change.direction === 'up' ? '+' : '-'}
                                                {formatPercent(change.percent, 0, locale)}
                                            </div>
                                        )}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                </div>
            </CardContent>

            {/* Footer */}
            <div className="border-t border-border/70 px-4 py-2.5">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground tabular-nums">
                        <span className="font-medium text-foreground">{formatCurrency(totalSpending)}</span> total across {chartData.length}
                    </p>
                    <Link
                        to="/categories"
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        View all
                        <ArrowRight className="h-3 w-3" />
                    </Link>
                </div>
            </div>
        </Card>
    )
}
