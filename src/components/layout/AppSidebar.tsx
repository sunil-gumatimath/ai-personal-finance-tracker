import { useLocation, Link } from "react-router-dom";
import {
	LayoutDashboard,
	Calendar,
	ArrowLeftRight,
	PiggyBank,
	Tags,
	Wallet,
	Target,
	Settings,
	CreditCard,
	ScrollText,
	BarChart3,
	Sparkles,
} from "lucide-react";
import {
	Sidebar,
	SidebarContent,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Logo } from "@/components/system/Logo";

// Canonical short labels — mirrored by ROUTE_TITLES (src/pages/index.ts)
// so sidebar, breadcrumbs and document titles always agree.
const NAV_GROUPS = [
	{
		label: "Overview",
		items: [
			{ title: "Dashboard", icon: LayoutDashboard, path: "/" },
			{ title: "AI Digest", icon: Sparkles, path: "/digest" },
			{ title: "Reports", icon: BarChart3, path: "/reports" },
			{ title: "Calendar", icon: Calendar, path: "/calendar" },
		],
	},
	{
		label: "Money",
		items: [
			{ title: "Transactions", icon: ArrowLeftRight, path: "/transactions" },
			{ title: "Budgets", icon: PiggyBank, path: "/budgets" },
			{ title: "Goals", icon: Target, path: "/goals" },
			{ title: "Debts", icon: CreditCard, path: "/debts" },
			{ title: "Accounts", icon: Wallet, path: "/accounts" },
		],
	},
	{
		label: "Manage",
		items: [
			{ title: "Categories", icon: Tags, path: "/categories" },
			{ title: "System Logs", icon: ScrollText, path: "/system-logs" },
			{ title: "Settings", icon: Settings, path: "/settings" },
		],
	},
];

export function AppSidebar() {
	const location = useLocation();

	return (
		<Sidebar className="border-r border-sidebar-border">
			<SidebarHeader className="h-[46px] justify-center border-b border-sidebar-border px-3 py-0">
				<Logo size="sm" showText={true} />
			</SidebarHeader>

			<SidebarContent>
				{NAV_GROUPS.map((group) => (
					<SidebarGroup key={group.label}>
						<SidebarGroupLabel>{group.label}</SidebarGroupLabel>
						<SidebarGroupContent>
							<SidebarMenu>
								{group.items.map((item) => (
									<SidebarMenuItem key={item.title}>
										<SidebarMenuButton
											asChild
											isActive={location.pathname === item.path}
										>
											<Link to={item.path}>
												<item.icon className="h-4 w-4" />
												<span>{item.title}</span>
											</Link>
										</SidebarMenuButton>
									</SidebarMenuItem>
								))}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>
				))}
			</SidebarContent>
		</Sidebar>
	);
}
