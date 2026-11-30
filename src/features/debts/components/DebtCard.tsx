import { useState } from "react";
import {
  CreditCard,
  Pencil,
  Trash2,
  MoreHorizontal,
  DollarSign,
  Home,
  Car,
  GraduationCap,
  Heart,
  Banknote,
  Building2,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Plus,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { parseTransactionDate } from "@/lib/date-utils";
import { formatUserDate } from "@/lib/format-date";
import { usePreferences } from "@/hooks/usePreferences";
import { currencyLocales } from "@/types/preferences";
import { DEBT_TYPES } from "@/hooks/useDebts";
import { toNumber, formatPercent } from "@/lib/number";
import { cn } from "@/lib/utils";
import type { Debt, DebtPayment } from "@/types";

/**
 * Icon per debt type. The value/label pairs are NOT repeated here — they come
 * from the single `debtTypes` list in @/hooks/useDebts, which the DebtModal
 * form also uses. This map previously duplicated the whole list, so a new debt
 * type could appear in the picker but render no icon (or vice versa).
 */
const DEBT_TYPE_ICONS: Record<string, LucideIcon> = {
  mortgage: Home,
  car_loan: Car,
  student_loan: GraduationCap,
  personal_loan: Banknote,
  credit_card: CreditCard,
  medical: Heart,
  other: Building2,
};

interface DebtCardProps {
  debt: Debt;
  expandedDebt: string | null;
  setExpandedDebt: (id: string | null) => void;
  /** This card's own payments only — the parent scopes the array per debt. */
  payments: DebtPayment[];
  /** True while this debt's history is being fetched. */
  isLoadingHistory: boolean;
  setSelectedDebt: (debt: Debt) => void;
  paymentFormData: {
    amount: string;
    principal_amount: string;
    interest_amount: string;
    payment_date: string;
    notes: string;
  };
  setPaymentFormData: React.Dispatch<React.SetStateAction<{
    amount: string;
    principal_amount: string;
    interest_amount: string;
    payment_date: string;
    notes: string;
  }>>;
  setIsPaymentDialogOpen: (open: boolean) => void;
  handleEdit: (debt: Debt) => void;
  handleMarkPaidOff: (debt: Debt) => void;
  handleDelete: (id: string) => void;
  getProgress: (debt: Debt) => number;
  calculatePayoffTime: (debt: Debt) => number | null;
  calculateTotalInterest: (debt: Debt) => number;
  formatCurrency: (val: number) => string;
}

export function DebtCard({
  debt,
  expandedDebt,
  setExpandedDebt,
  payments,
  isLoadingHistory,
  setSelectedDebt,
  paymentFormData,
  setPaymentFormData,
  setIsPaymentDialogOpen,
  handleEdit,
  handleMarkPaidOff,
  handleDelete,
  getProgress,
  calculatePayoffTime,
  calculateTotalInterest,
  formatCurrency,
}: DebtCardProps) {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const { preferences } = usePreferences();

  const DebtIcon = DEBT_TYPE_ICONS[debt.type] ?? CreditCard;
  // Defensive in-card scope: even if the parent hands us a wider array, only
  // THIS debt's payments may render here.
  const debtPayments = payments.filter((p) => p.debt_id === debt.id);
  const hasOriginalAmount = toNumber(debt.original_amount) > 0;
  const progress = hasOriginalAmount ? getProgress(debt) : null;
  const locale = currencyLocales[preferences.currency] || "en-US";
  const apr = formatPercent(toNumber(debt.interest_rate), 2, locale);
  const isPaidOff = debt.current_balance === 0;
  const payoffMonths = calculatePayoffTime(debt);
  const totalInterest = calculateTotalInterest(debt);
  const isExpanded = expandedDebt === debt.id;
  const historyPanelId = `debt-history-${debt.id}`;

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border bg-card/40 backdrop-blur-md p-5 transition duration-300 hover:bg-card/70 h-fit",
        isPaidOff
          ? "border-green-500/30 shadow-[0_4px_20px_rgb(34,197,94,0.03)]"
          : "border-border/50",
      )}
      style={
        !isPaidOff
          ? {
              borderColor: isExpanded ? `${debt.color}30` : undefined,
              boxShadow: isExpanded
                ? `0 10px 30px -10px ${debt.color}15, 0 1px 3px 0 ${debt.color}05`
                : "none",
            }
          : undefined
      }
    >
      <div className="absolute inset-0 bg-gradient-to-br from-white/[0.01] to-transparent pointer-events-none" />
      <div className="relative space-y-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3 flex-1">
            <div
              className="rounded-xl p-2.5 shrink-0 transition-transform duration-300 group-hover:scale-105"
              style={{ backgroundColor: `${debt.color}15` }}
            >
              <DebtIcon className="h-5 w-5" style={{ color: debt.color }} aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold tracking-tight truncate">
                  {debt.name}
                </h3>
                {isPaidOff && (
                  <Badge className="bg-[var(--success)]/10 text-[var(--success)] border border-[var(--success)]/20 shrink-0">
                    Paid Off
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap mt-0.5">
                <span>
                  {DEBT_TYPES.find((t) => t.value === debt.type)?.label}
                </span>
                {debt.lender && (
                  <>
                    <span>•</span>
                    <span>{debt.lender}</span>
                  </>
                )}
                {toNumber(debt.interest_rate) > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-[var(--warning)] font-semibold">
                      {apr} APR
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={
                isExpanded
                  ? `Collapse ${debt.name} payment history`
                  : `Expand ${debt.name} payment history`
              }
              aria-expanded={isExpanded}
              aria-controls={historyPanelId}
              onClick={() => setExpandedDebt(isExpanded ? null : debt.id)}
            >
              {isExpanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`More actions for ${debt.name}`}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!isPaidOff && (
                  <DropdownMenuItem
                    onClick={() => {
                      setSelectedDebt(debt);
                      setPaymentFormData({
                        ...paymentFormData,
                        amount: debt.minimum_payment.toString(),
                      });
                      setIsPaymentDialogOpen(true);
                    }}
                  >
                    <DollarSign className="mr-2 h-4 w-4" aria-hidden="true" />
                    Record Payment
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => handleEdit(debt)}>
                  <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                  Edit
                </DropdownMenuItem>
                {!isPaidOff && (
                  <DropdownMenuItem onClick={() => handleMarkPaidOff(debt)}>
                    <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Mark as Paid Off
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Delete confirmation */}
        <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
          <AlertDialogContent className="sm:max-w-[425px]">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-destructive">
                Delete Debt
              </AlertDialogTitle>
              <AlertDialogDescription>
                Delete <strong>"{debt.name}"</strong> and its payment history? This
                action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:gap-2">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={isDeleting}
                onClick={(e) => {
                  // preventDefault keeps the dialog open until the async
                  // delete resolves, then we close manually.
                  e.preventDefault();
                  if (isDeleting) return;
                  setIsDeleting(true);
                  Promise.resolve(handleDelete(debt.id)).finally(() => {
                    setIsDeleting(false);
                    setConfirmDeleteOpen(false);
                  });
                }}
              >
                {isDeleting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Progress bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground font-medium">
              Payoff Progress
            </span>
            {progress !== null && (
              <span className="font-semibold" style={{ color: debt.color }}>
                {Math.round(progress)}% paid
              </span>
            )}
          </div>
          {progress !== null ? (
            <>
              <Progress
                value={progress}
                className="h-2 rounded-full bg-secondary/50"
                style={
                  {
                    "--progress-color": debt.color,
                  } as React.CSSProperties
                }
              />
              <div className="flex justify-between gap-2 text-xs font-medium">
                <span className="text-foreground font-semibold">
                  {formatCurrency(toNumber(debt.current_balance))} remaining
                </span>
                <span className="flex items-center gap-1.5 min-w-0">
                  {toNumber(debt.interest_rate) > 0 && (
                    <span className="shrink-0 rounded-full border border-[var(--warning)]/20 bg-[var(--warning)]/10 px-1.5 py-0.5 font-bold text-[var(--warning)]">
                      {apr} APR
                    </span>
                  )}
                  <span className="text-muted-foreground shrink-0">
                    of {formatCurrency(toNumber(debt.original_amount))}
                  </span>
                </span>
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-border/50 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              Add an original amount to track payoff progress.
            </p>
          )}
        </div>

        {/* Quick stats */}
        {!isPaidOff && (
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-border/30 text-center">
            <div>
              <p className="text-xs text-muted-foreground font-medium">
                Min Payment
              </p>
              <p className="text-xs font-bold text-foreground mt-0.5 tabular-nums">
                {formatCurrency(toNumber(debt.minimum_payment))}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground font-medium">
                Due Date
              </p>
              <p className="text-xs font-bold text-foreground mt-0.5">
                {debt.due_day ? `Day ${debt.due_day}` : "N/A"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground font-medium">
                Payoff Time
              </p>
              <p className="text-xs font-bold text-foreground mt-0.5">
                {payoffMonths === null
                  ? "Never (min too low)"
                  : payoffMonths > 12
                    ? `${Math.floor(payoffMonths / 12)}y ${payoffMonths % 12}m`
                    : `${payoffMonths} months`}
              </p>
            </div>
          </div>
        )}

        {/* Expanded content - Payment history */}
        {isExpanded && (
          <div
            id={historyPanelId}
            className="pt-4 border-t border-border/40 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-foreground">
                Recent Payments
              </h4>
              {!isPaidOff && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1 active:scale-[0.98] transition-transform duration-150 ease-out"
                  onClick={() => {
                    setSelectedDebt(debt);
                    setPaymentFormData({
                      ...paymentFormData,
                      amount: debt.minimum_payment.toString(),
                    });
                    setIsPaymentDialogOpen(true);
                  }}
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add Payment
                </Button>
              )}
            </div>

            {isLoadingHistory ? (
              <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground text-center py-6 bg-muted/20 rounded-xl border border-dashed border-border/50">
                <Loader2
                  className="h-3.5 w-3.5 motion-safe:animate-spin"
                  aria-hidden="true"
                />
                Loading payment history…
              </p>
            ) : debtPayments.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6 bg-muted/20 rounded-xl border border-dashed border-border/50">
                No payments recorded yet
              </p>
            ) : (
              <div className="relative pl-6 border-l border-dashed border-border/80 space-y-3 ml-3 py-1">
                {debtPayments.map((payment) => (
                  <div key={payment.id} className="relative group/item">
                    {/* Dotted indicator */}
                    <div
                      aria-hidden="true"
                      className="absolute -left-[31px] top-1.5 h-4.5 w-4.5 rounded-full border-2 border-background bg-card flex items-center justify-center transition-colors duration-200"
                      style={{ borderColor: debt.color }}
                    >
                      <div
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: debt.color }}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl border border-border/30 bg-card/60 backdrop-blur-sm transition-colors duration-200 hover:border-border/60 hover:bg-card/90 gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-foreground tabular-nums">
                            {formatCurrency(toNumber(payment.amount))}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium">
                            {formatUserDate(
                              parseTransactionDate(payment.payment_date),
                              preferences,
                            )}
                          </span>
                        </div>
                        {payment.notes && (
                          <p className="text-xs text-muted-foreground italic font-medium truncate">
                            “{payment.notes}”
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--income)]/10 text-[var(--income)] border border-[var(--income)]/20 shrink-0 tabular-nums whitespace-nowrap">
                          Principal:{" "}
                          {formatCurrency(toNumber(payment.principal_amount))}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--warning)]/10 text-[var(--warning)] border border-[var(--warning)]/20 shrink-0 tabular-nums whitespace-nowrap">
                          Interest: {formatCurrency(toNumber(payment.interest_amount))}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Interest projection */}
            {!isPaidOff && totalInterest > 0 && (
              <div className="p-3 rounded-xl bg-[var(--warning)]/5 border border-amber-500/10">
                <p className="text-xs text-[var(--warning)]/90 leading-relaxed font-medium">
                  <strong>Interest Warning:</strong> At this minimum payment
                  rate, you'll pay approximately{" "}
                  <strong className="text-[var(--warning)]">
                    {formatCurrency(totalInterest)}
                  </strong>{" "}
                  in interest over{" "}
                  {payoffMonths && payoffMonths > 12
                    ? `${Math.floor(payoffMonths / 12)} years and ${payoffMonths % 12} months`
                    : `${payoffMonths} months`}
                  .
                </p>
              </div>
            )}
          </div>
        )}

        {/* Quick action for active debts */}
        {!isPaidOff && !isExpanded && (
          <Button
            className="w-full h-9 text-xs"
            variant="outline"
            onClick={() => {
              setSelectedDebt(debt);
              setPaymentFormData({
                ...paymentFormData,
                amount: debt.minimum_payment.toString(),
              });
              setIsPaymentDialogOpen(true);
            }}
          >
            <DollarSign className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Record Payment
          </Button>
        )}
      </div>
    </div>
  );
}
