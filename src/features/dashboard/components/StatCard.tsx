import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface StatCardProps {
    title: string
    value: string
    changeType?: 'positive' | 'negative' | 'neutral'
    /**
     * Tints the main value with income/expense semantic colors — used when the
     * figure itself is money-positive/negative (e.g. a negative monthly net),
     * independent of any trend direction.
     */
    valueSemantic?: 'positive' | 'negative'
    percentageChange?: string
    trendDescription?: string
    subtitle?: string
}

// Money semantics follow the shared --income/--expense tokens (see Reports.tsx).
const SEMANTIC_TEXT = {
    positive: 'text-[var(--income)]',
    negative: 'text-[var(--expense)]',
} as const

const SEMANTIC_BADGE = {
    positive: 'bg-[var(--income)]/10 text-[var(--income)] border-[var(--income)]/20',
    negative: 'bg-[var(--expense)]/10 text-[var(--expense)] border-[var(--expense)]/20',
} as const

export function StatCard({
    title,
    value,
    changeType = 'neutral',
    valueSemantic,
    percentageChange,
    trendDescription,
    subtitle,
}: StatCardProps) {
    // `neutral` gets no arrow at all. A card like "Total Balance" has no
    // time series behind it, so decorating it with TrendingUp implied a trend
    // that isn't measured. Reserve the arrows for cards that pass a real delta.
    const showTrendIcon = changeType !== 'neutral'
    const TrendIcon = changeType === 'positive'
        ? TrendingUp
        : changeType === 'negative'
            ? TrendingDown
            : Minus

    return (
        // `surface`, not an opaque bg-card at rounded-2xl: every other panel in
        // the app is a translucent `.surface` at rounded-xl, so these four cards
        // used to read as a different component entirely.
        <Card className="surface gap-0 py-0 backdrop-blur-sm">
            <CardContent className="p-4 sm:p-5">
                {/* Header with title and percentage badge */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span className="text-xs sm:text-sm font-medium text-muted-foreground min-w-0 truncate">
                        {title}
                    </span>
                    {percentageChange && (
                        <div className={cn(
                            "flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border",
                            changeType === 'positive' && SEMANTIC_BADGE.positive,
                            changeType === 'negative' && SEMANTIC_BADGE.negative,
                            changeType === 'neutral' && "bg-muted/50 text-muted-foreground border-border/30"
                        )}>
                            {showTrendIcon && <TrendIcon className="h-3 w-3" />}
                            <span className="tabular-nums">{percentageChange}</span>
                        </div>
                    )}
                </div>

                {/* Main Value */}
                <div className="mb-3 min-w-0">
                    <span className={cn(
                        "block truncate text-xl sm:text-2xl xl:text-3xl font-bold tracking-tight text-foreground tabular-nums",
                        valueSemantic && SEMANTIC_TEXT[valueSemantic]
                    )}>
                        {value}
                    </span>
                </div>

                {/* Trend Description */}
                {trendDescription && (
                    <div className={cn(
                        "flex items-center gap-1.5 text-sm font-semibold mb-1",
                        changeType === 'positive' && SEMANTIC_TEXT.positive,
                        changeType === 'negative' && SEMANTIC_TEXT.negative,
                        changeType === 'neutral' && "text-muted-foreground"
                    )}>
                        <span>{trendDescription}</span>
                        {showTrendIcon && <TrendIcon className="h-3.5 w-3.5" />}
                    </div>
                )}

                {/* Subtitle */}
                {subtitle && (
                    <p className="text-xs text-muted-foreground/70">
                        {subtitle}
                    </p>
                )}
            </CardContent>
        </Card>
    )
}
