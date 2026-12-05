import { useState, useEffect } from "react";
import {
	Sparkles,
	AlertCircle,
	ChevronRight,
	Brain,
	Trophy,
	X,
	RefreshCw,
	Settings,
	Pause,
	Play,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { Insight } from "@/hooks/useAIInsights";
import { cn } from "@/lib/utils";

interface AICoachProps {
	/**
	 * Insights are owned by the Dashboard's single useAIInsights instance and
	 * passed down, so the card and other consumers share one fetch + one
	 * dismissal state.
	 */
	insights: Insight[];
	isLoading: boolean;
	dismissInsight: (id: string) => Promise<void> | void;
	/** Set when insight loading failed — renders a slim retry row instead of vanishing. */
	error?: string | null;
	onRetry?: () => void;
	/** No provider key saved — offer the setup path, not a retry that can't help. */
	aiConfigured?: boolean;
}

const ROTATION_INTERVAL_MS = 8000;

export function AICoach({
	insights,
	isLoading,
	dismissInsight,
	error,
	onRetry,
	aiConfigured = true,
}: AICoachProps) {
	const [currentIndex, setCurrentIndex] = useState(0);
	const [userPaused, setUserPaused] = useState(false);
	// Hover and focus are tracked separately: mouseleave must not resume
	// rotation (and silence the live region) while focus is still inside.
	const [hoverPaused, setHoverPaused] = useState(false);
	const [focusPaused, setFocusPaused] = useState(false);
	const isPaused = userPaused || hoverPaused || focusPaused;

	// No reset effect needed: the index is clamped defensively at render time
	// (below) and rotation wraps via modulo, so a stale index after a
	// dismissal can never read `undefined`.

	// Rotate only while there is something to rotate to AND the user isn't
	// reading (hover/focus-within pauses the timer).
	useEffect(() => {
		if (insights.length <= 1 || isPaused) return;
		const timer = setInterval(() => {
			setCurrentIndex((prev) => (prev + 1) % insights.length);
		}, ROTATION_INTERVAL_MS);
		return () => clearInterval(timer);
	}, [insights.length, isPaused]);

	// Loading skeleton
	if (isLoading) {
		return (
			<Card className="surface backdrop-blur-sm">
				<CardContent className="p-4">
					<div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
						<Skeleton className="h-10 w-10 rounded-lg shrink-0" />
						<div className="flex-1 space-y-2">
							<Skeleton className="h-4 w-20" />
							<Skeleton className="h-4 w-48" />
							<Skeleton className="h-3 w-64" />
						</div>
						<Skeleton className="h-8 w-20 rounded-md" />
					</div>
				</CardContent>
			</Card>
		);
	}

	// No API key: the request can't succeed, so don't dress a setup gap up as
	// a transient network failure with a Retry button.
	if (!aiConfigured) {
		return (
			<Card className="border-[var(--warning)]/30 bg-[var(--warning)]/5">
				<CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
					<div className="flex min-w-0 items-center gap-3">
						<Brain className="h-4 w-4 shrink-0 text-[var(--warning)]" />
						<div className="min-w-0">
							<p className="text-sm font-medium">AI Coach needs an API key</p>
							<p className="text-xs text-muted-foreground">
								Add a Kilo Gateway key to get personalized coaching and
								anomaly alerts.
							</p>
						</div>
					</div>
					<Button asChild variant="outline" size="sm" className="h-8 shrink-0">
						<Link to="/settings">
							<Settings className="mr-1.5 h-3.5 w-3.5" />
							Open Settings
						</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}

	// Fetch failed and nothing to show — slim retry row instead of silently
	// disappearing.
	if (insights.length === 0 && error) {
		return (
			<Card className="border-destructive/30 bg-destructive/5" role="alert">
				<CardContent className="flex items-center justify-between gap-3 p-3">
					<div className="flex min-w-0 items-center gap-2">
						<AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
						<p className="truncate text-sm text-muted-foreground">
							Couldn&apos;t load your AI insights
						</p>
					</div>
					{onRetry && (
						<Button
							variant="outline"
							size="sm"
							className="h-7 shrink-0 text-xs"
							onClick={onRetry}
						>
							<RefreshCw className="mr-1.5 h-3 w-3" />
							Retry
						</Button>
					)}
				</CardContent>
			</Card>
		);
	}

	if (insights.length === 0) return null;

	// Clamp defensively at render time too (covers the single frame between a
	// dismissal and the reset effect running).
	const clampedIndex = Math.min(currentIndex, insights.length - 1);
	const currentInsight = insights[clampedIndex];
	if (!currentInsight) return null;

	const getIcon = (type: Insight["type"]) => {
		switch (type) {
			case "anomaly":
				return <AlertCircle className="h-4 w-4 text-destructive" />;
			case "kudo":
				return <Trophy className="h-4 w-4 text-[var(--income)]" />;
			case "coaching":
				return <Brain className="h-4 w-4 text-[var(--info)]" />;
			default:
				return <Sparkles className="h-4 w-4 text-[var(--warning)]" />;
		}
	};

	const getTypeStyles = (type: Insight["type"]) => {
		switch (type) {
			case "anomaly":
				return "bg-destructive/10 text-destructive border-destructive/25 dark:bg-destructive/15";
			case "kudo":
				return "bg-[var(--income)]/10 text-[var(--income)] border-[var(--income)]/25";
			case "coaching":
				return "bg-[var(--info)]/10 text-[var(--info)] border-[var(--info)]/25 dark:bg-[var(--info)]/15";
			default:
				return "bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/25";
		}
	};

	const getTypeLabel = (type: Insight["type"]) => {
		switch (type) {
			case "anomaly":
				return "Alert";
			case "kudo":
				return "Achievement";
			case "coaching":
				return "Tip";
			default:
				return "Insight";
		}
	};

	return (
		<Card className="surface backdrop-blur-sm"
			onMouseEnter={() => setHoverPaused(true)}
			onMouseLeave={() => setHoverPaused(false)}
			onFocus={() => setFocusPaused(true)}
			onBlur={() => setFocusPaused(false)}
		>
			<CardContent className="p-4">
				<div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
					{/* Icon */}
					<div className="flex items-center gap-3 shrink-0">
						<div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
							{getIcon(currentInsight.type)}
						</div>
					</div>

					{/* Content — keyed remount gives a short crossfade on swap.
					    aria-live is off while auto-rotation is running so screen
					    readers aren't spammed every 8s; it stays polite while
					    paused so manual selections are still announced. */}
					<div aria-live={isPaused ? "polite" : "off"} aria-atomic="true" className="flex-1 min-w-0">
					<div
						key={currentInsight.id || clampedIndex}
						className="space-y-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-[120ms]"
					>
						<div className="flex items-center gap-2">
							<Badge
								variant="outline"
								className={cn(
									"text-xs px-2 py-0 border font-medium rounded-full",
									getTypeStyles(currentInsight.type),
								)}
							>
								{getTypeLabel(currentInsight.type)}
							</Badge>
							<span className="text-[10px] uppercase font-bold tracking-widest text-muted-foreground/60">
								AI Financial Coach
							</span>
						</div>
						<h2 className="text-sm font-semibold text-foreground truncate">
							{currentInsight.title}
						</h2>
						<p className="text-xs text-muted-foreground line-clamp-1">
							{currentInsight.description}
						</p>
					</div>
					</div>

					{/* Actions */}
					<div className="flex flex-wrap items-center gap-3 shrink-0">
							{insights.length > 1 && (
								<Button
									size="sm"
									variant="ghost"
									className="h-8 w-8 rounded-lg active:scale-[0.98]"
									aria-label={userPaused ? "Play insights" : "Pause insights"}
									aria-pressed={userPaused}
									onClick={() => setUserPaused((prev) => !prev)}
								>
									{userPaused ? (
										<Play className="h-4 w-4" aria-hidden="true" />
									) : (
										<Pause className="h-4 w-4" aria-hidden="true" />
									)}
								</Button>
							)}
						{insights.length > 1 && (
							<div className="flex items-center gap-1.5 mr-2">
								{insights.map((_, i) => (
									<button
										key={i}
										type="button"
										aria-label={`Show insight ${i + 1} of ${insights.length}`}
										aria-current={clampedIndex === i ? "true" : undefined}
										onClick={() => setCurrentIndex(i)}
										className={cn(
											// The visible dot is tiny, so a transparent ::after extends
											// the tap target to ~26px without enlarging the visual.
											"relative h-1.5 rounded-full transition-[width,background-color] duration-200 ease-out after:content-[''] after:absolute after:-inset-2.5 after:rounded-full",
											clampedIndex === i
												? "bg-primary w-3"
												: "bg-muted-foreground/30 hover:bg-muted-foreground/50 w-1.5",
										)}
									/>
								))}
							</div>
						)}
						<Button
							size="sm"
							className="h-8 font-medium rounded-lg active:scale-[0.98]"
							onClick={() =>
								window.dispatchEvent(
									new CustomEvent("open-ai-chat", {
										detail: {
											initialPrompt: `Tell me more about this insight: "${currentInsight.title}" - ${currentInsight.description}`,
										},
									}),
								)
							}
						>
							Chat
							<ChevronRight className="ml-1 h-3.5 w-3.5" />
						</Button>
						<Button
							variant="ghost"
							size="icon"
							className="h-8 w-8 text-muted-foreground hover:text-foreground"
							aria-label="Dismiss this insight"
							title="Dismiss this insight"
							onClick={() => dismissInsight(currentInsight.id)}
						>
							<X className="h-3.5 w-3.5" />
						</Button>
					</div>
				</div>
			</CardContent>
		</Card>
	);
}
