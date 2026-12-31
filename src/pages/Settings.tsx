import { useState, useEffect, useRef, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
	User,
	Shield,
	Palette,
	LogOut,
	Brain,
	ChevronRight,
	Globe,
	Save,
	AlertTriangle,
	Eye,
	EyeOff,
	Loader2,
	Check,
	ExternalLink,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/initials";
import { useAuth } from "@/contexts/AuthContext";
import { usePreferences } from "@/hooks/usePreferences";
import { PageHeading } from "@/components/layout";
import {
	FREE_AI_MODELS,
	DEFAULT_AI_MODEL,
	resolveAllowedModel,
} from "@/lib/ai-models";
import { cn } from "@/lib/utils";
import {
	ACCENT_OPTIONS,
	THEME_OPTIONS,
	type AccentName,
} from "@/components/system/themes";
import { useAccentSelection } from "@/hooks/useAccentSelection";
import type { Preferences } from "@/types/preferences";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type SettingsSection = "profile" | "preferences" | "ai" | "security";

const SETTINGS_NAV: ReadonlyArray<{
	id: SettingsSection;
	label: string;
	icon: typeof User;
}> = [
	{ id: "profile", label: "Profile", icon: User },
	{ id: "preferences", label: "Preferences", icon: Palette },
	{ id: "ai", label: "AI Integration", icon: Brain },
	{ id: "security", label: "Security", icon: Shield },
];

const VALID_SECTIONS = new Set<string>(SETTINGS_NAV.map((item) => item.id));

const ACCENT_SWATCHES: Record<AccentName, string> = {
	default: "#4b5bd6",
	emerald: "#10b981",
	navy: "#1e40af",
	violet: "#7c3aed",
	cyan: "#0891b2",
	rose: "#e11d48",
	amber: "#d95f0e",
};

/**
 * Transient inline "Saved ✓" feedback for instantly-applied preferences.
 */
function SavedIndicator({ visible }: { visible: boolean }) {
	return (
		<span
			aria-live="polite"
			className={cn(
				"inline-flex items-center gap-1 text-xs font-medium text-[var(--success)] transition-opacity duration-200 ease-out",
				visible ? "opacity-100" : "opacity-0",
			)}
		>
			<Check className="h-3 w-3" aria-hidden="true" />
			Saved
		</span>
	);
}

/** Standard horizontal key-value row used inside Settings panels. */
function SettingRow({
	title,
	description,
	htmlFor,
	children,
}: {
	title: string;
	description?: ReactNode;
	htmlFor?: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
			<div className="min-w-0 space-y-0.5">
				{htmlFor ? (
					<Label
						htmlFor={htmlFor}
						className="text-[13.5px] font-medium text-foreground cursor-pointer"
					>
						{title}
					</Label>
				) : (
					<p className="text-[13.5px] font-medium text-foreground">{title}</p>
				)}
				{description && (
					<p className="text-xs text-muted-foreground leading-relaxed">
						{description}
					</p>
				)}
			</div>
			<div className="shrink-0 sm:flex sm:items-center sm:justify-end">
				{children}
			</div>
		</div>
	);
}

function ThemeModeSwitch() {
	const { theme, setTheme } = useTheme();

	return (
		<div
			role="group"
			aria-label="Appearance mode"
			className="inline-flex items-center rounded-md bg-muted p-0.5 gap-0.5"
		>
			{THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
				const selected = theme === value;
				return (
					<button
						key={value}
						type="button"
						onClick={() => setTheme(value)}
						aria-pressed={selected}
						className={cn(
							"inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-[5px] text-xs font-medium transition-colors cursor-pointer",
							selected
								? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_var(--border)]"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						<Icon className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{label}</span>
					</button>
				);
			})}
		</div>
	);
}

function AccentSwatchPicker() {
	const { accent, selectAccent } = useAccentSelection();

	return (
		<div
			role="group"
			aria-label="Accent color"
			className="flex flex-wrap items-center gap-2"
		>
			{ACCENT_OPTIONS.map(({ value, label }) => {
				const selected = accent === value;
				return (
					<button
						key={value}
						type="button"
						onClick={() => selectAccent(value)}
						aria-label={`${label} accent`}
						aria-pressed={selected}
						title={label}
						className={cn(
							"relative flex h-6 w-6 items-center justify-center rounded-full border transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
							selected
								? "scale-110 border-foreground/40 ring-2 ring-ring ring-offset-2 ring-offset-card"
								: "border-black/15 dark:border-white/15 hover:scale-105",
						)}
						style={{ backgroundColor: ACCENT_SWATCHES[value] }}
					>
						{selected && (
							<Check
								className="h-3 w-3 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]"
								aria-hidden="true"
							/>
						)}
					</button>
				);
			})}
		</div>
	);
}

export function Settings() {
	const { user, signOut, updateProfile, resetPassword, deleteAccount } =
		useAuth();
	const { preferences, savePreferences } = usePreferences();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const rawSection = searchParams.get("section") ?? "profile";
	const activeSection: SettingsSection = VALID_SECTIONS.has(rawSection)
		? (rawSection as SettingsSection)
		: "profile";

	const setActiveSection = (section: SettingsSection) => {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				if (section === "profile") next.delete("section");
				else next.set("section", section);
				return next;
			},
			{ replace: true },
		);
	};

	const [isSavingProfile, setIsSavingProfile] = useState(false);
	const [isSendingReset, setIsSendingReset] = useState(false);
	const [isDeletingAccount, setIsDeletingAccount] = useState(false);
	const [aiSaving, setAiSaving] = useState(false);
	const [showKey, setShowKey] = useState(false);
	const [savedSection, setSavedSection] = useState<"interface" | null>(null);
	const savedTimeoutRef = useRef<number | null>(null);
	const [profileData, setProfileData] = useState({
		fullName: user?.user_metadata?.full_name || "",
		email: user?.email || "",
	});

	const initials = getInitials(user?.user_metadata?.full_name || user?.email);
	const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

	useEffect(() => {
		setProfileData({
			fullName: user?.user_metadata?.full_name || "",
			email: user?.email || "",
		});
	}, [user?.user_metadata?.full_name, user?.email]);

	const [aiSettings, setAiSettings] = useState({
		kilocodeApiKey: "",
		kilocodeModel: resolveAllowedModel(preferences.kilocodeModel),
	});

	useEffect(() => {
		setAiSettings((prev) => ({
			kilocodeApiKey: prev.kilocodeApiKey,
			kilocodeModel: resolveAllowedModel(preferences.kilocodeModel),
		}));
	}, [preferences.kilocodeModel]);

	const handleProfileUpdate = async () => {
		setIsSavingProfile(true);
		try {
			const { error } = await updateProfile({
				full_name: profileData.fullName,
			});

			if (error) throw error;
			toast.success("Profile updated successfully");
		} catch (error) {
			console.error("Error updating profile:", error);
			toast.error(
				error instanceof Error ? error.message : "Failed to update profile",
			);
		} finally {
			setIsSavingProfile(false);
		}
	};

	const handleInstantPreferenceSave = async (
		section: "interface",
		patch: Partial<Preferences>,
	) => {
		try {
			await savePreferences(patch);
			setSavedSection(section);
			if (savedTimeoutRef.current !== null) {
				window.clearTimeout(savedTimeoutRef.current);
			}
			savedTimeoutRef.current = window.setTimeout(() => {
				setSavedSection(null);
				savedTimeoutRef.current = null;
			}, 2000);
		} catch (error) {
			console.error("Failed to save preference:", error);
			toast.error("Couldn't save preference");
		}
	};

	const handleAiSave = async () => {
		const activeKey = aiSettings.kilocodeApiKey;
		const activeKeyConfigured = preferences.kilocodeApiKeyConfigured;

		if (!activeKey?.trim() && !activeKeyConfigured) {
			toast.error("KiloCode API key is required");
			return;
		}

		setAiSaving(true);
		try {
			const apiKeys: {
				kilocodeApiKey?: string;
			} = {};
			const kiloKey = aiSettings.kilocodeApiKey.trim();
			if (kiloKey) apiKeys.kilocodeApiKey = kiloKey;

			await savePreferences(
				{
					aiProvider: "kilocode",
					kilocodeModel: aiSettings.kilocodeModel.trim() || DEFAULT_AI_MODEL,
				},
				apiKeys,
			);
			setAiSettings((prev) => ({
				...prev,
				kilocodeApiKey: "",
			}));
			toast.success("AI settings saved successfully");
		} catch (error) {
			console.error("Failed to save AI settings:", error);
			toast.error(
				error instanceof Error ? error.message : "Failed to save AI settings",
			);
		} finally {
			setAiSaving(false);
		}
	};

	const handlePasswordReset = async () => {
		if (!user?.email || isSendingReset) return;

		setIsSendingReset(true);
		try {
			const { error } = await resetPassword(user.email);
			if (error) throw error;
			toast.success("Password reset email sent");
		} catch (error) {
			console.error("Error sending reset email:", error);
			toast.error(
				error instanceof Error
					? error.message
					: "Failed to send password reset email",
			);
		} finally {
			setIsSendingReset(false);
		}
	};

	const handleDeleteAccount = async () => {
		if (isDeletingAccount) return;
		setIsDeletingAccount(true);
		try {
			await deleteAccount();
			setIsDeleteDialogOpen(false);
			toast.success("Account deleted. You can sign up again anytime.", {
				description:
					"Your account and all associated data have been permanently deleted.",
			});
			navigate("/login", { replace: true });
		} catch (error) {
			console.error("Error deleting account:", error);
			toast.error("Failed to delete account");
			setIsDeletingAccount(false);
		}
	};

	return (
		<div className="space-y-6">
			<PageHeading path="/settings" />

			{/* Mobile horizontal underline nav */}
			<nav
				aria-label="Settings sections"
				className="flex items-center gap-1 overflow-x-auto border-b border-border md:hidden scrollbar-hide"
			>
				{SETTINGS_NAV.map((item) => {
					const active = activeSection === item.id;
					return (
						<button
							key={item.id}
							type="button"
							onClick={() => setActiveSection(item.id)}
							aria-current={active ? "page" : undefined}
							className={cn(
								"relative inline-flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer",
								active
									? "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-[2px] after:rounded-full after:bg-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<item.icon className="h-3.5 w-3.5" aria-hidden="true" />
							<span>{item.label}</span>
						</button>
					);
				})}
			</nav>

			<div className="grid gap-6 md:grid-cols-[190px_minmax(0,680px)] md:items-start">
				{/* Desktop left settings rail */}
				<aside
					aria-label="Settings sections"
					className="hidden md:flex flex-col gap-0.5 sticky top-[68px]"
				>
					{SETTINGS_NAV.map((item) => {
						const active = activeSection === item.id;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => setActiveSection(item.id)}
								aria-current={active ? "page" : undefined}
								className={cn(
									"flex h-[30px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13.5px] transition-colors cursor-pointer",
									active
										? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.05),0_0_0_1px_var(--border)] dark:bg-muted dark:shadow-none"
										: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
								)}
							>
								<item.icon
									className={cn(
										"h-4 w-4 shrink-0",
										active ? "opacity-100" : "opacity-75",
									)}
									aria-hidden="true"
								/>
								<span className="truncate">{item.label}</span>
							</button>
						);
					})}
				</aside>

				{/* Settings content pane */}
				<div className="min-w-0 space-y-4">
					{activeSection === "profile" && (
						<section className="surface overflow-hidden">
							<div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
								<h2 className="text-[13.5px] font-semibold">Profile</h2>
							</div>
							<div className="divide-y divide-border/60">
								<div className="flex items-center gap-3.5 px-4 py-3.5">
									<Avatar className="h-11 w-11">
										<AvatarImage
											src={user?.user_metadata?.avatar_url || undefined}
											alt={user?.user_metadata?.full_name || "User avatar"}
										/>
										<AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
											{initials}
										</AvatarFallback>
									</Avatar>
									<div className="min-w-0">
										<p className="truncate text-[13.5px] font-medium text-foreground">
											{user?.user_metadata?.full_name || "User"}
										</p>
										<p className="truncate text-xs text-muted-foreground">
											{user?.email}
										</p>
									</div>
								</div>

								<SettingRow
									title="Full name"
									description="Shown in the sidebar and greeting."
									htmlFor="fullName"
								>
									<Input
										id="fullName"
										name="fullName"
										autoComplete="name"
										value={profileData.fullName}
										onChange={(e) =>
											setProfileData({
												...profileData,
												fullName: e.target.value,
											})
										}
										className="w-full sm:w-64"
										placeholder="Enter your name"
									/>
								</SettingRow>

								<SettingRow
									title="Email address"
									description="Managed by your authentication provider."
									htmlFor="email"
								>
									<Input
										id="email"
										name="email"
										type="email"
										autoComplete="email"
										value={profileData.email}
										disabled
										className="w-full sm:w-64 bg-muted/40"
									/>
								</SettingRow>
							</div>
							<div className="flex justify-end border-t border-border/70 bg-muted/25 px-4 py-2.5">
								<Button
									onClick={handleProfileUpdate}
									disabled={isSavingProfile}
									size="sm"
									className="cursor-pointer"
								>
									{isSavingProfile ? (
										<>
											<Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
											Saving…
										</>
									) : (
										"Save Changes"
									)}
								</Button>
							</div>
						</section>
					)}

					{activeSection === "preferences" && (
						<>
							<section className="surface overflow-hidden">
								<div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
									<h2 className="text-[13.5px] font-semibold">Appearance</h2>
									<SavedIndicator visible={savedSection === "interface"} />
								</div>
								<div className="divide-y divide-border/60">
									<SettingRow
										title="Theme"
										description="Choose light, dark, or match your system."
									>
										<ThemeModeSwitch />
									</SettingRow>

									<SettingRow
										title="Accent color"
										description="Applies across buttons, charts, and active indicators."
									>
										<AccentSwatchPicker />
									</SettingRow>
								</div>
							</section>

							<section className="surface overflow-hidden">
								<div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
									<h2 className="text-[13.5px] font-semibold">
										Regional &amp; Privacy
									</h2>
									<SavedIndicator visible={savedSection === "interface"} />
								</div>
								<div className="divide-y divide-border/60">
									<SettingRow
										title="Currency"
										description="Default currency used across totals and budgets."
										htmlFor="currency-select"
									>
										<Select
											value={preferences.currency}
											onValueChange={(v) =>
												void handleInstantPreferenceSave("interface", {
													currency: v,
												})
											}
										>
											<SelectTrigger
												id="currency-select"
												className="h-8 w-full sm:w-44 text-[13px] cursor-pointer"
											>
												<Globe className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="USD">USD ($)</SelectItem>
												<SelectItem value="EUR">EUR (€)</SelectItem>
												<SelectItem value="GBP">GBP (£)</SelectItem>
												<SelectItem value="INR">INR (₹)</SelectItem>
												<SelectItem value="JPY">JPY (¥)</SelectItem>
											</SelectContent>
										</Select>
									</SettingRow>

									<SettingRow
										title="Date format"
										description="Used for transactions, reports, digests, and goals."
										htmlFor="date-format-select"
									>
										<Select
											value={preferences.dateFormat}
											onValueChange={(v) =>
												void handleInstantPreferenceSave("interface", {
													dateFormat: v,
												})
											}
										>
											<SelectTrigger
												id="date-format-select"
												className="h-8 w-full sm:w-56 text-[13px] cursor-pointer"
											>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="MM/dd/yyyy">
													MM/DD/YYYY — 12/31/2026
												</SelectItem>
												<SelectItem value="dd/MM/yyyy">
													DD/MM/YYYY — 31/12/2026
												</SelectItem>
												<SelectItem value="yyyy-MM-dd">
													YYYY-MM-DD — 2026-12-31
												</SelectItem>
											</SelectContent>
										</Select>
									</SettingRow>

									<SettingRow
										title="Hide balances"
										description="Mask every monetary figure app-wide when sharing your screen."
										htmlFor="hide-balances-toggle"
									>
										<Switch
											id="hide-balances-toggle"
											checked={preferences.hideBalances}
											onCheckedChange={(checked) =>
												void handleInstantPreferenceSave("interface", {
													hideBalances: checked,
												})
											}
											className="cursor-pointer"
										/>
									</SettingRow>
								</div>
							</section>
						</>
					)}

					{activeSection === "ai" && (
						<section className="surface overflow-hidden">
							<div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
								<h2 className="text-[13.5px] font-semibold">AI Integration</h2>
								<span
									className={cn(
										"inline-flex items-center gap-1.5 text-xs",
										preferences.kilocodeApiKeyConfigured
											? "text-[var(--income)] font-medium"
											: "text-muted-foreground",
									)}
								>
									<span
										className={cn(
											"h-1.5 w-1.5 rounded-full",
											preferences.kilocodeApiKeyConfigured
												? "bg-[var(--income)]"
												: "bg-muted-foreground/50",
										)}
										aria-hidden="true"
									/>
									{preferences.kilocodeApiKeyConfigured
										? "Configured"
										: "Not configured"}
								</span>
							</div>

							<div className="divide-y divide-border/60">
								<SettingRow
									title="Provider"
									description="KiloCode Gateway powers financial coaching, digests, and AI chat."
								>
									<a
										href="https://app.kilo.ai"
										target="_blank"
										rel="noopener noreferrer"
										className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline underline-offset-2"
									>
										Get API key at app.kilo.ai
										<ExternalLink className="h-3 w-3" aria-hidden="true" />
									</a>
								</SettingRow>

								<SettingRow
									title="API key"
									description={
										preferences.kilocodeApiKeyConfigured
											? "A key is encrypted server-side. Enter a new key to replace it."
											: "Encrypted and stored server-side. Never saved in browser storage."
									}
									htmlFor="aiApiKey"
								>
									<div className="relative flex w-full sm:w-72 items-center">
										<Input
											id="aiApiKey"
											name="aiApiKey"
											type={showKey ? "text" : "password"}
											autoComplete="off"
											placeholder={
												preferences.kilocodeApiKeyConfigured
													? "Configured — enter new key to replace"
													: "Kilo Gateway API key (sk-…)"
											}
											value={aiSettings.kilocodeApiKey}
											onChange={(e) =>
												setAiSettings((prev) => ({
													...prev,
													kilocodeApiKey: e.target.value,
												}))
											}
											className="font-mono pr-8"
										/>
										<button
											type="button"
											onClick={() => setShowKey((current) => !current)}
											aria-label={showKey ? "Hide API key" : "Show API key"}
											aria-pressed={showKey}
											className="absolute right-2.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer flex items-center justify-center"
										>
											{showKey ? (
												<EyeOff className="h-3.5 w-3.5" />
											) : (
												<Eye className="h-3.5 w-3.5" />
											)}
										</button>
									</div>
								</SettingRow>

								<SettingRow
									title="Model"
									description="Only curated free Kilo Gateway models are accepted."
									htmlFor="kilocodeModel"
								>
									<Select
										value={aiSettings.kilocodeModel}
										onValueChange={(v) =>
											setAiSettings((prev) => ({ ...prev, kilocodeModel: v }))
										}
									>
										<SelectTrigger
											id="kilocodeModel"
											className="h-8 text-[13px] w-full sm:w-72"
										>
											<SelectValue placeholder="Select a free model">
												{FREE_AI_MODELS.find(
													(m) => m.id === aiSettings.kilocodeModel,
												)?.label ?? "Select a free model"}
											</SelectValue>
										</SelectTrigger>
										<SelectContent>
											{FREE_AI_MODELS.map((m) => (
												<SelectItem key={m.id} value={m.id} className="py-2">
													<span className="flex flex-col">
														<span>{m.label}</span>
														<span className="text-[10px] text-muted-foreground">
															{m.context} context — {m.description}
														</span>
													</span>
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</SettingRow>
							</div>

							<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-t border-border/70 bg-muted/25 px-4 py-2.5">
								<p className="text-[11px] text-muted-foreground">
									Prompts include your balances, transactions, budgets, goals,
									and debts.
								</p>
								<Button
									onClick={handleAiSave}
									disabled={aiSaving}
									size="sm"
									className="shrink-0 cursor-pointer self-end sm:self-auto"
								>
									{aiSaving ? (
										<Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
									) : (
										<Save className="h-3.5 w-3.5" />
									)}
									{aiSaving ? "Saving…" : "Save AI Settings"}
								</Button>
							</div>
						</section>
					)}

					{activeSection === "security" && (
						<>
							<section className="surface overflow-hidden">
								<div className="border-b border-border/70 px-4 py-3">
									<h2 className="text-[13.5px] font-semibold">
										Authentication
									</h2>
								</div>
								<div className="divide-y divide-border/60">
									<SettingRow
										title="Password reset"
										description="Send a password reset link to your registered email."
									>
										<Button
											variant="outline"
											size="sm"
											onClick={handlePasswordReset}
											disabled={isSendingReset}
											className="cursor-pointer"
										>
											{isSendingReset ? (
												<>
													<Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
													Sending…
												</>
											) : (
												<>
													Send Link
													<ChevronRight className="h-3.5 w-3.5" />
												</>
											)}
										</Button>
									</SettingRow>

									<SettingRow
										title="Sign out"
										description="End your current session on this browser."
									>
										<Button
											variant="outline"
											size="sm"
											onClick={signOut}
											className="cursor-pointer"
										>
											<LogOut className="h-3.5 w-3.5" />
											Sign Out
										</Button>
									</SettingRow>
								</div>
							</section>

							<section className="surface border-destructive/30 overflow-hidden">
								<div className="border-b border-destructive/15 px-4 py-3">
									<h2 className="text-[13.5px] font-semibold text-destructive">
										Danger Zone
									</h2>
								</div>
								<SettingRow
									title="Delete account"
									description="Permanently delete your account and wipe all financial data."
								>
									<AlertDialog
										open={isDeleteDialogOpen}
										onOpenChange={(open) => {
											if (!isDeletingAccount) setIsDeleteDialogOpen(open);
										}}
									>
										<AlertDialogTrigger asChild>
											<Button
												variant="destructive"
												size="sm"
												className="cursor-pointer"
												disabled={isDeletingAccount}
											>
												{isDeletingAccount ? (
													<>
														<Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
														Deleting…
													</>
												) : (
													<>
														<AlertTriangle className="h-3.5 w-3.5" />
														Delete Account
													</>
												)}
											</Button>
										</AlertDialogTrigger>
										<AlertDialogContent>
											<AlertDialogHeader>
												<AlertDialogTitle>
													Are you absolutely sure?
												</AlertDialogTitle>
												<AlertDialogDescription>
													This action cannot be undone. This will permanently
													delete your account and completely wipe all of your
													financial data, including accounts, transactions,
													budgets, goals, and debts from our servers.
												</AlertDialogDescription>
											</AlertDialogHeader>
											<AlertDialogFooter>
												<AlertDialogCancel disabled={isDeletingAccount}>
													Cancel
												</AlertDialogCancel>
												<AlertDialogAction
													disabled={isDeletingAccount}
													onClick={(e) => {
														e.preventDefault();
														void handleDeleteAccount();
													}}
													className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
												>
													{isDeletingAccount ? (
														<>
															<Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
															Deleting…
														</>
													) : (
														"Yes, delete my account"
													)}
												</AlertDialogAction>
											</AlertDialogFooter>
										</AlertDialogContent>
									</AlertDialog>
								</SettingRow>
							</section>
						</>
					)}
				</div>
			</div>
		</div>
	);
}
