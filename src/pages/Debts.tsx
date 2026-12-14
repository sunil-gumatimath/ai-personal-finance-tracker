import {
  Plus,
  TrendingDown,
  Calendar,
  Calculator,
  Zap,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useDebts } from "@/hooks/useDebts";
import { usePreferences } from "@/hooks/usePreferences";
import { currencyLocales } from "@/types/preferences";
import { PageHeading } from "@/components/layout";
import { ErrorState } from "@/components/system/ErrorState";
import {
  DebtCard,
  DebtModal,
  PaymentModal,
  StrategyDialog,
} from "@/features/debts";
import { toNumber, formatPercent } from "@/lib/number";
import type { DebtPayment } from "@/types";

const NO_PAYMENTS: DebtPayment[] = [];

const DEBT_TAB_TRIGGER_CLASS =
  "border-0 border-b-2 border-transparent bg-transparent text-muted-foreground rounded-none px-1 py-2 font-semibold text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-primary dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-foreground";

export function Debts() {
  const { preferences } = usePreferences();
  const locale = currencyLocales[preferences.currency] || "en-US";
  const {
    loading,
    loadError,
    retryLoad,
    debts,
    paymentsByDebt,
    loadingPaymentsId,
    isSaving,
    isDialogOpen,
    setIsDialogOpen,
    isPaymentDialogOpen,
    setIsPaymentDialogOpen,
    isStrategyDialogOpen,
    setIsStrategyDialogOpen,
    editingDebt,
    selectedDebt,
    setSelectedDebt,
    expandedDebt,
    setExpandedDebt,
    activeTab,
    setActiveTab,
    extraPayment,
    setExtraPayment,
    formData,
    setFormData,
    paymentFormData,
    setPaymentFormData,
    handleSubmit,
    handlePaymentSubmit,
    handleDelete,
    handleMarkPaidOff,
    handleEdit,
    resetForm,
    getProgress,
    calculatePayoffTime,
    calculateTotalInterest,
    snowballStrategy,
    avalancheStrategy,
    activeDebts,
    paidOffDebts,
    totalDebt,
    totalOriginal,
    totalMinPayment,
    avgInterestRate,
    totalPaid,
    simulations,
    formatCurrency,
  } = useDebts();

  if (loading) {
    return <DebtsSkeleton />;
  }

  // Calculate payoff metrics for overall summary. A missing original amount
  // must not fake a 100%-paid signal — show 0 until there's a real baseline.
  const payoffProgress = totalOriginal === 0 ? 0 : (totalPaid / totalOriginal) * 100;
  // Active cards lead with the costliest debt: highest APR first.
  const activeDebtsByApr = [...activeDebts].sort(
    (a, b) => toNumber(b.interest_rate) - toNumber(a.interest_rate),
  );

  return (
    <div className="space-y-6">
			{/* Header */}
			<PageHeading
				path="/debts"
				actions={
					<>
						{activeDebts.length > 1 && (
							<Button
								variant="outline"
								onClick={() => setIsStrategyDialogOpen(true)}
								className="gap-2"
							>
								<Calculator className="h-4 w-4" />
								Payoff Planner
							</Button>
						)}
						<Button
							onClick={() => {
								resetForm();
								setIsDialogOpen(true);
							}}
							className="gap-2"
						>
							<Plus className="h-4 w-4" />
							Add Debt
						</Button>
					</>
				}
			/>

			{/* A failed fetch must never render as "you have no debts". */}
			{loadError && (
				<ErrorState
					title="Couldn't load your debts"
					message={loadError}
					onRetry={() => {
						void retryLoad();
					}}
				/>
			)}

      {debts.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border bg-card">
          <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-muted-foreground mb-3">
              <TrendingDown className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold mb-1">No Debts Tracked</h3>
            <p className="text-xs text-muted-foreground max-w-sm mb-4">
              Add your credit cards, loans, or other debts to visualize your payoff timeline and save on interest.
            </p>
            <Button
              onClick={() => {
                resetForm();
                setIsDialogOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Your First Debt
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Payoff Progress Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-[10px] border border-border bg-card sm:[&>*:nth-child(2)]:border-l lg:[&>*+*]:border-l [&>*:nth-child(n+2)]:border-t sm:[&>*:nth-child(2)]:border-t-0 lg:[&>*:nth-child(n+2)]:border-t-0 [&>*]:border-border">
            <div className="sm:col-span-2 flex flex-col justify-between gap-2 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Total Debt Remaining</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Math.round(payoffProgress)}% paid off
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
                  {formatCurrency(totalDebt)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  of {formatCurrency(totalOriginal)} original
                </span>
              </div>
              <Progress value={payoffProgress} className="h-1.5 bg-muted" />
            </div>

            <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
              <span className="text-[12.5px] text-muted-foreground">Monthly Minimums</span>
              <span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
                {formatCurrency(totalMinPayment)}
              </span>
              <span className="text-xs text-muted-foreground">Required base payment pool</span>
            </div>

            <div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
              <span className="text-[12.5px] text-muted-foreground">Weighted Average APR</span>
              <span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
                {formatPercent(avgInterestRate, 2, locale)}
              </span>
              <span className="text-xs text-muted-foreground">Across {activeDebts.length} active debts</span>
            </div>
          </div>

          {/* Quick Payoff Accelerator Promo */}
          {activeDebts.length > 1 && (
            <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-primary flex items-center gap-1.5">
                  <Zap className="h-4 w-4" aria-hidden="true" />
                  Accelerate payoff with Rollover Strategy
                </h4>
                <p className="text-xs text-muted-foreground">
                  Save interest by automatically rolling completed minimum payments into the next target debt.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setIsStrategyDialogOpen(true)}
                className="shrink-0"
              >
                Compare Strategies
              </Button>
            </div>
          )}

          {/* Main Debt Lists Tabs */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="space-y-4"
          >
            <div className="flex items-center justify-between border-b pb-1">
              <TabsList className="bg-transparent h-auto p-0 gap-4">
                <TabsTrigger
                  value="active"
                  className={DEBT_TAB_TRIGGER_CLASS}
                >
                  Active ({activeDebts.length})
                </TabsTrigger>
                <TabsTrigger
                  value="paid"
                  className={DEBT_TAB_TRIGGER_CLASS}
                >
                  Paid Off ({paidOffDebts.length})
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="active" className="space-y-4 outline-none">
              {activeDebts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center bg-card/20 rounded-xl border border-dashed">
                  <CheckCircle2 className="h-10 w-10 text-[var(--success)] mb-2" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-foreground">You are debt-free!</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    All listed debts are paid off. Incredible job!
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
                  {activeDebtsByApr.map((debt) => (
                    <DebtCard
                      key={debt.id}
                      debt={debt}
                      expandedDebt={expandedDebt}
                      setExpandedDebt={setExpandedDebt}
                      payments={paymentsByDebt[debt.id] ?? NO_PAYMENTS}
                      isLoadingHistory={loadingPaymentsId === debt.id}
                      setSelectedDebt={setSelectedDebt}
                      setPaymentFormData={setPaymentFormData}
                      setIsPaymentDialogOpen={setIsPaymentDialogOpen}
                      handleEdit={handleEdit}
                      handleMarkPaidOff={handleMarkPaidOff}
                      handleDelete={handleDelete}
                      getProgress={getProgress}
                      calculatePayoffTime={calculatePayoffTime}
                      calculateTotalInterest={calculateTotalInterest}
                      formatCurrency={formatCurrency}
                    />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="paid" className="space-y-4 outline-none">
              {paidOffDebts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center bg-card/20 rounded-xl border border-dashed">
                  <Calendar className="h-10 w-10 text-muted-foreground mb-2" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-foreground">No Paid Off Debts Yet</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Record payments or mark accounts as paid off to see them here!
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
                  {paidOffDebts.map((debt) => (
                    <DebtCard
                      key={debt.id}
                      debt={debt}
                      expandedDebt={expandedDebt}
                      setExpandedDebt={setExpandedDebt}
                      payments={paymentsByDebt[debt.id] ?? NO_PAYMENTS}
                      isLoadingHistory={loadingPaymentsId === debt.id}
                      setSelectedDebt={setSelectedDebt}
                      setPaymentFormData={setPaymentFormData}
                      setIsPaymentDialogOpen={setIsPaymentDialogOpen}
                      handleEdit={handleEdit}
                      handleMarkPaidOff={handleMarkPaidOff}
                      handleDelete={handleDelete}
                      getProgress={getProgress}
                      calculatePayoffTime={calculatePayoffTime}
                      calculateTotalInterest={calculateTotalInterest}
                      formatCurrency={formatCurrency}
                    />
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Forms & Dialog Modals */}
      <DebtModal
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        editingDebt={editingDebt}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSubmit}
        onCancel={() => setIsDialogOpen(false)}
        isSaving={isSaving}
      />

      <PaymentModal
        open={isPaymentDialogOpen}
        onOpenChange={setIsPaymentDialogOpen}
        selectedDebt={selectedDebt}
        formData={paymentFormData}
        setFormData={setPaymentFormData}
        onSubmit={handlePaymentSubmit}
        onCancel={() => setIsPaymentDialogOpen(false)}
        isSaving={isSaving}
      />

      <StrategyDialog
        open={isStrategyDialogOpen}
        onOpenChange={setIsStrategyDialogOpen}
        extraPayment={extraPayment}
        setExtraPayment={setExtraPayment}
        totalMinPayment={totalMinPayment}
        formatCurrency={formatCurrency}
        simulations={simulations}
        avalancheStrategy={avalancheStrategy}
        snowballStrategy={snowballStrategy}
      />
    </div>
  );
}

/** Loading skeleton shaped like the loaded Debts page layout. */
function DebtsSkeleton() {
  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-32 rounded-md" />
          <Skeleton className="h-9 w-28 rounded-md" />
        </div>
      </div>
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-36 rounded-xl sm:col-span-2" />
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-36 rounded-xl" />
      </div>
      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-64 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

