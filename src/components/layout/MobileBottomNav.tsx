import { Link, useLocation } from "react-router-dom";
import {
	ArrowLeftRight,
	LayoutDashboard,
	Menu,
	PiggyBank,
	Wallet,
} from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";

const PRIMARY_ITEMS = [
	{ label: "Home", path: "/", icon: LayoutDashboard },
	{ label: "Activity", path: "/transactions", icon: ArrowLeftRight },
	{ label: "Budgets", path: "/budgets", icon: PiggyBank },
	{ label: "Accounts", path: "/accounts", icon: Wallet },
] as const;

export function MobileBottomNav() {
	const location = useLocation();
	const { toggleSidebar } = useSidebar();

	return (
		<nav
			aria-label="Mobile navigation"
			className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
		>
			<div className="grid h-14 grid-cols-5 items-stretch">
				{PRIMARY_ITEMS.map((item) => {
					const active = location.pathname === item.path;
					return (
						<Link
							key={item.path}
							to={item.path}
							aria-current={active ? "page" : undefined}
							className={cn(
								"flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
								active
									? "text-foreground font-medium"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<item.icon
								className={cn(
									"h-[18px] w-[18px]",
									active && "text-primary",
								)}
								aria-hidden="true"
							/>
							<span className="truncate">{item.label}</span>
						</Link>
					);
				})}
				<button
					type="button"
					onClick={toggleSidebar}
					aria-label="Open full navigation menu"
					className="flex flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
				>
					<Menu className="h-[18px] w-[18px]" aria-hidden="true" />
					<span>More</span>
				</button>
			</div>
		</nav>
	);
}
