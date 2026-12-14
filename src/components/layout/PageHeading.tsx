import type { ReactNode } from "react";
import { ROUTE_SUBTITLES, ROUTE_TITLES } from "@/pages";

interface PageHeadingProps {
	/** Route path — the canonical label and subtitle come from the route tables. */
	path: string;
	/** Overrides the canonical route subtitle when a page needs its own copy. */
	subtitle?: string;
	actions?: ReactNode;
	children?: ReactNode;
}

/**
 * The one heading block every route renders.
 *
 * Previously each page hand-wrote its own `<h1 className="text-2xl sm:text-3xl
 * font-bold tracking-tight">` and its own label, so the H1 text disagreed with
 * the sidebar/breadcrumb/document title on half the routes and the sizing
 * drifted too. Reading the label from ROUTE_TITLES removes that whole class of
 * mismatch by construction.
 */
export function PageHeading({ path, subtitle, actions, children }: PageHeadingProps) {
	const title = ROUTE_TITLES[path] ?? "Dashboard";
	const description = subtitle ?? ROUTE_SUBTITLES[path];

	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2.5">
					<h1 className="text-[23px] font-semibold tracking-[-0.022em] leading-[1.2] text-balance">
						{title}
					</h1>
					{children}
				</div>
				{description && (
					<p className="mt-1 text-[13.5px] text-muted-foreground text-pretty">
						{description}
					</p>
				)}
			</div>
			{actions && (
				<div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
					{actions}
				</div>
			)}
		</div>
	);
}
