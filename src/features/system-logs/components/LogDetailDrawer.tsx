import { useState } from "react";
import {
	Activity,
	ArrowUpDown,
	Check,
	CheckCircle2,
	Clock,
	Copy,
	FileText,
	Info,
	Shield,
	User,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
} from "@/components/ui/sheet";
import {
	formatAction,
	formatFieldName,
	formatFieldValue,
	formatMetadata,
	formatResource,
	formatTimestamp,
	getFieldChanges,
	safeJsonParse,
	shouldShowField,
	type FormatOptions,
} from "@/lib/log-formatter";
import type { LogEntry } from "@/types/api";
import {
	getActionColor,
	getActionIconComponent,
	getSeverityConfig,
} from "./log-visuals";

interface LogDetailDrawerProps {
	log: LogEntry | null;
	open: boolean;
	onClose: () => void;
	/** Currency/locale threaded from user preferences. */
	formatOptions?: FormatOptions;
}

/** Icon-only ghost button that copies a value and flashes a check on success. */
function CopyButton({ value, label }: { value: string; label: string }) {
	const [copied, setCopied] = useState(false);
	const [failed, setFailed] = useState(false);

	const handleCopy = async () => {
		setFailed(false);
		try {
			await navigator.clipboard.writeText(value);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			// Clipboard unavailable (permissions/insecure context) — surface it.
			setFailed(true);
			window.setTimeout(() => setFailed(false), 2000);
		}
	};

	return (
		<span className="flex items-center gap-1">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				className="h-6 w-6 shrink-0"
				onClick={handleCopy}
				aria-label={`Copy ${label}`}
			>
				{copied ? (
					<Check className="h-3 w-3 text-[var(--success)]" aria-hidden="true" />
				) : (
					<Copy className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
				)}
			</Button>
			{/* Success and failure both announce politely; failure is also visible. */}
			<span role="status" aria-live="polite" className="sr-only">
				{failed ? "Copy failed" : copied ? "Copied" : ""}
			</span>
			{failed && (
				<span className="text-[10px] text-destructive whitespace-nowrap">
					Copy failed
				</span>
			)}
		</span>
	);
}

/**
 * Slide-in detail drawer for a single log entry, built on the Radix-backed
 * Sheet primitive (focus trap, Escape, scroll lock, return focus).
 */
export function LogDetailDrawer({
	log,
	open,
	onClose,
	formatOptions,
}: LogDetailDrawerProps) {
	return (
		<Sheet
			open={open && log !== null}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) onClose();
			}}
		>
			<SheetContent
				side="right"
				className="w-full max-w-2xl gap-0 border-l bg-card p-0 sm:max-w-2xl"
			>
				{log && (
					<>
						{/* Drawer Header */}
						<div className="flex items-center gap-3 p-6 pr-14 border-b bg-muted/30">
							{(() => {
								const actionColors = getActionColor(log.action);
								const IconComp = getActionIconComponent(log.action);
								return (
									<div
										className={`flex items-center justify-center h-12 w-12 rounded-xl border shrink-0 ${actionColors.bg} ${actionColors.border} ${actionColors.text}`}
									>
										<IconComp className="h-5 w-5" aria-hidden="true" />
									</div>
								);
							})()}
							<div className="min-w-0">
								<SheetTitle className="text-lg font-semibold truncate">
									{formatAction(log.action)}
								</SheetTitle>
								<SheetDescription className="text-xs mt-0.5">
									{formatTimestamp(log.timestamp, formatOptions).absolute}
								</SheetDescription>
							</div>
						</div>

						{/* Drawer Content */}
						<div className="flex-1 overflow-y-auto overscroll-contain p-6 space-y-6 custom-scrollbar">
							{/* Summary Card */}
							<div className="space-y-3">
								<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
									Event Details
								</h3>
								<Card>
									<CardContent className="p-0 divide-y">
										<div className="flex items-center justify-between gap-4 p-4">
											<span className="text-sm text-muted-foreground flex items-center gap-2 shrink-0">
												<User className="h-3.5 w-3.5" />
												User
											</span>
											<span className="min-w-0 truncate text-sm font-medium">
												{log.userEmail || "System"}
											</span>
										</div>
										<div className="flex items-center justify-between p-4">
											<span className="text-sm text-muted-foreground flex items-center gap-2">
												<Shield className="h-3.5 w-3.5" />
												Status
											</span>
											<div className="flex items-center gap-1.5">
												{log.status === "success" ? (
													<CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
												) : (
													<XCircle className="h-4 w-4 text-destructive" />
												)}
												<span className="text-sm font-medium capitalize">
													{log.status}
												</span>
											</div>
										</div>
										<div className="flex items-center justify-between p-4">
											<span className="text-sm text-muted-foreground flex items-center gap-2">
												<Activity className="h-3.5 w-3.5" />
												Severity
											</span>
											{(() => {
												const config = getSeverityConfig(log.severity);
												return (
													<Badge
														variant="outline"
														className={`text-xs font-medium border inline-flex items-center gap-1.5 ${config.solid ?? config.color}`}
													>
														<config.icon className="h-3 w-3 shrink-0" aria-hidden="true" />
														{config.label}
													</Badge>
												);
											})()}
										</div>
										<div className="flex items-center justify-between gap-2 p-4">
											<span className="text-sm text-muted-foreground flex items-center gap-2 shrink-0">
												<FileText className="h-3.5 w-3.5" />
												Resource
											</span>
											<span className="flex items-center gap-1 min-w-0">
												<span className="font-mono text-xs sm:text-sm text-muted-foreground bg-muted/50 px-2 py-0.5 rounded truncate">
													{formatResource(log.resource).short}
												</span>
												<CopyButton
													value={log.resource}
													label="resource ID"
												/>
											</span>
										</div>
										<div className="flex items-center justify-between p-4">
											<span className="text-sm text-muted-foreground flex items-center gap-2">
												<Clock className="h-3.5 w-3.5" />
												Time
											</span>
											<span className="text-sm font-medium">
												{formatTimestamp(log.timestamp, formatOptions).relative}
											</span>
										</div>
									</CardContent>
								</Card>
							</div>

							{/* Changes */}
							{(log.oldValue !== null || log.newValue !== null) && (
								<div className="space-y-3">
									<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
										<ArrowUpDown className="h-3.5 w-3.5" />
										Changes
									</h3>
									<Card>
										<CardContent className="p-0 divide-y">
											{(() => {
												const fieldChanges = getFieldChanges(
													log.oldValue,
													log.newValue,
													formatOptions,
												);

												if (fieldChanges.length === 0) {
													const isDeletion = log.oldValue && !log.newValue;
													const isCreation = !log.oldValue && log.newValue;

													if (isDeletion && log.oldValue) {
														const oldObj =
															safeJsonParse<Record<string, unknown>>(
																log.oldValue,
															) ?? {};
														return Object.entries(oldObj)
															.filter(([key]) => shouldShowField(key))
															.map(([key, value]) => (
																<div
																	key={key}
																	className="flex items-center justify-between p-4 text-sm"
																>
																	<span className="text-muted-foreground">
																		{formatFieldName(key)}
																	</span>
																	<span className="font-mono text-sm bg-destructive/10 text-destructive px-2 py-0.5 rounded line-through decoration-destructive/50">
																		{formatFieldValue(key, value, formatOptions)}
																	</span>
																</div>
															));
													}

													if (isCreation && log.newValue) {
														const newObj =
															safeJsonParse<Record<string, unknown>>(
																log.newValue,
															) ?? {};
														return Object.entries(newObj)
															.filter(([key]) => shouldShowField(key))
															.map(([key, value]) => (
																<div
																	key={key}
																	className="flex items-center justify-between p-4 text-sm"
																>
																	<span className="text-muted-foreground">
																		{formatFieldName(key)}
																	</span>
																	<span className="font-mono text-sm bg-[var(--success)]/10 text-[var(--success)] px-2 py-0.5 rounded">
																		{formatFieldValue(key, value, formatOptions)}
																	</span>
																</div>
															));
													}

													return (
														<div className="p-5 text-sm text-muted-foreground text-center">
															No field-level changes detected
														</div>
													);
												}

												return fieldChanges.map((change, i) => (
													<div key={i} className="p-4 space-y-2.5">
														<span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
															{formatFieldName(change.field)}
														</span>
														<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
															<div className="px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/20 font-mono text-destructive break-words">
																<span className="text-[10px] font-semibold uppercase tracking-wider text-destructive/70 block mb-1">
																	Before
																</span>
																{formatFieldValue(
																	change.field,
																	change.oldValue,
																	formatOptions,
																)}
															</div>
															<div className="px-3 py-2 rounded-lg bg-[var(--success)]/10 border border-[var(--success)]/20 font-mono text-[var(--success)] break-words">
																<span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--success)]/70 block mb-1">
																	After
																</span>
																{formatFieldValue(
																	change.field,
																	change.newValue,
																	formatOptions,
																)}
															</div>
														</div>
													</div>
												));
											})()}
										</CardContent>
									</Card>
								</div>
							)}

							{/* Metadata */}
							{Object.keys(log.metadata ?? {}).length > 0 && (
								<div className="space-y-3">
									<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
										<Info className="h-3.5 w-3.5" />
										Metadata
									</h3>
									<Card>
										<CardContent className="p-0 divide-y">
											{formatMetadata(log.metadata ?? {}, formatOptions).map(
												(item, i) => (
													<div
														key={i}
														className="flex items-center justify-between gap-2 p-4 text-sm"
													>
														<span className="text-muted-foreground">
															{item.label}
														</span>
														<span className="flex items-center gap-1 min-w-0">
															<span className="font-mono text-xs sm:text-sm bg-muted/50 px-2 py-0.5 rounded break-all">
																{item.value}
															</span>
															<CopyButton
																value={item.value}
																label={item.label.toLowerCase()}
															/>
														</span>
													</div>
												),
											)}
										</CardContent>
									</Card>
								</div>
							)}
						</div>

						{/* Drawer Footer */}
						<div className="p-4 border-t bg-muted/20">
							<Button onClick={onClose} variant="outline" className="w-full">
								Close
							</Button>
						</div>
					</>
				)}
			</SheetContent>
		</Sheet>
	);
}
