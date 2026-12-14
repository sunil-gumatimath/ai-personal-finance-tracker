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

const SEMANTIC_TEXT = {
    positive: 'text-[var(--income)]',
    negative: 'text-[var(--expense)]',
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
    const metaText = percentageChange
        ? trendDescription
            ? `${percentageChange} ${trendDescription.toLowerCase()}`
            : percentageChange
        : trendDescription || subtitle

    return (
        <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
            <span className="text-[12.5px] text-muted-foreground truncate">
                {title}
            </span>
            <span
                className={cn(
                    'block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums',
                    valueSemantic && SEMANTIC_TEXT[valueSemantic]
                )}
            >
                {value}
            </span>
            {metaText && (
                <span
                    className={cn(
                        'truncate text-xs tabular-nums',
                        changeType === 'positive' && SEMANTIC_TEXT.positive,
                        changeType === 'negative' && SEMANTIC_TEXT.negative,
                        changeType === 'neutral' && 'text-muted-foreground'
                    )}
                >
                    {metaText}
                </span>
            )}
        </div>
    )
}
