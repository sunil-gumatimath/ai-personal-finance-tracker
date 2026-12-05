import { useId } from "react";
import { cn } from "@/lib/utils";

interface LogoProps {
	size?: "sm" | "md" | "lg" | "xl";
	showText?: boolean;
	vertical?: boolean;
	className?: string;
}

export function Logo({
	size = "md",
	showText = true,
	vertical = false,
	className,
}: LogoProps) {
	const iconSizes = {
		sm: "h-5 w-5",
		md: "h-6 w-6",
		lg: "h-9 w-9",
		xl: "h-12 w-12",
	};

	// Unique per instance. The gradient id used to be a fixed string, so every
	// <Logo> on a page (sidebar, loader, error states) emitted a duplicate DOM id
	// — invalid HTML, and every glyph resolved to the first instance's gradient.
	// Strip the ":" React's useId injects — colons are legal in an id but can
	// trip SVG url(#…) references in older engines.
	const gradientId = useId().replace(/:/g, "");

	const textSizes = {
		sm: {
			title: "text-sm font-extrabold tracking-[-0.03em]",
			subtitle: "text-[9px] font-semibold tracking-wider",
		},
		md: {
			title: "text-base font-extrabold tracking-[-0.03em]",
			subtitle: "text-[10px] font-semibold tracking-wider",
		},
		lg: {
			title: "text-2xl font-extrabold tracking-[-0.035em]",
			subtitle: "text-xs font-semibold tracking-wider",
		},
		xl: {
			title: "text-3xl font-extrabold tracking-[-0.04em]",
			subtitle: "text-sm font-semibold tracking-wider",
		},
	};

	return (
		<div
			className={cn(
				"inline-flex items-center select-none",
				vertical ? "flex-col gap-3 text-center" : "flex-row gap-2.5",
				className,
			)}
		>
			{/* Brand Mark from rak-project */}
			<svg
				viewBox="0 0 32 32"
				fill="none"
				xmlns="http://www.w3.org/2000/svg"
				className={cn(
					iconSizes[size],
					"shrink-0 rounded-[22%] shadow-sm",
				)}
				aria-hidden="true"
			>
				<defs>
					<linearGradient
						id={gradientId}
						x1="0"
						y1="0"
						x2="1"
						y2="1"
					>
						<stop offset="0%" stopColor="#198754" />
						<stop offset="100%" stopColor="#146c43" />
					</linearGradient>
				</defs>
				<rect width="32" height="32" rx="7" fill={`url(#${gradientId})`} />
				<g
					fill="none"
					stroke="#ffffff"
					strokeWidth="2.4"
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					<path d="M10 9h12" />
					<path d="M10 13.5h12" />
					<path d="M14 9c3.4 0 5 1.8 5 4.5S17.4 18 14 18h-3.5l9 6.5" />
				</g>
			</svg>

			{/* Typography / Wordmark */}
			{showText && (
				<div
					className={cn(
						"flex flex-col leading-none",
						vertical ? "items-center" : "items-start",
					)}
				>
					<span
						className={cn(
							"text-foreground tracking-[-0.03em]",
							textSizes[size].title,
						)}
					>
						{/* translate="no": stop auto-translate garbling the brand name. */}
						<span translate="no">Finance</span>
						<span className="text-primary font-black ml-[1px]" translate="no">
							Tracker
						</span>
					</span>
					<div className="flex items-center gap-1 mt-1">
						<span
							className={cn(
								"uppercase text-muted-foreground/75 font-bold tracking-wider",
								textSizes[size].subtitle,
							)}
							translate="no"
						>
							AI Finance
						</span>
					</div>
				</div>
			)}
		</div>
	);
}

