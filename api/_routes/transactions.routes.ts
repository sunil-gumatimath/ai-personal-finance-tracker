import { getAuthedUserId } from "../_services/auth.service.js";
import type { ApiRequest, ApiResponse } from "../_utils/types.js";
import {
	bulkCategorizeUserTransactions,
	bulkDeleteUserTransactions,
	createUserTransaction,
	deleteUserTransaction,
	getTransactionSummary,
	importUserTransactions,
	listUserTransactions,
	processDueRecurringTransactions,
	updateUserTransaction,
} from "../_services/transactions.service.js";
import { sendApiError } from "../_utils/respond.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
	const userId = await getAuthedUserId(req);
	if (!userId) {
		res.status(401).json({ error: "Unauthorized" });
		return;
	}

	const id = req.query?.id;

	if (id && typeof id === "string") {
		if (req.method === "PUT") {
			try {
				const transaction = await updateUserTransaction(
					req,
					userId,
					id,
					req.body || {},
				);
				res.status(200).json({ transaction });
			} catch (error) {
				console.error("Transactions PUT error:", error);
				sendApiError(res, error);
			}
			return;
		}

		if (req.method === "DELETE") {
			try {
				await deleteUserTransaction(req, userId, id);
				res.status(200).json({ ok: true });
			} catch (error) {
				console.error("Transactions DELETE error:", error);
				sendApiError(res, error);
			}
			return;
		}

		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	if (req.method === "GET") {
		if (req.query?.action === "summary") {
			try {
				const summary = await getTransactionSummary(userId, req.query);
				res.status(200).json(summary);
			} catch (error) {
				console.error("Transactions summary error:", error);
				sendApiError(res, error);
			}
			return;
		}

		try {
			// `total` / `truncated` let the client tell a complete set from a
			// capped one. Reports and the Transactions page both display a
			// truncation notice, and previously had to guess from the row count.
			const { transactions, total, truncated } = await listUserTransactions(
				userId,
				req.query,
			);
			res.status(200).json({ transactions, total, truncated });
		} catch (error) {
			console.error("Transactions GET error:", error);
			sendApiError(res, error);
		}
		return;
	}

	if (req.method === "POST") {
		// Bulk delete, bulk categorize, and CSV batch import actions
		if (req.query?.action === "bulk-delete") {
			try {
				const result = await bulkDeleteUserTransactions(
					req,
					userId,
					req.body?.ids,
				);
				res.status(200).json(result);
			} catch (error) {
				console.error("Transactions bulk-delete error:", error);
				sendApiError(res, error);
			}
			return;
		}

		if (req.query?.action === "bulk-categorize") {
			try {
				const result = await bulkCategorizeUserTransactions(
					req,
					userId,
					req.body || {},
				);
				res.status(200).json(result);
			} catch (error) {
				console.error("Transactions bulk-categorize error:", error);
				sendApiError(res, error);
			}
			return;
		}

		if (req.query?.action === "import") {
			try {
				const result = await importUserTransactions(
					req,
					userId,
					req.body || {},
				);
				res.status(201).json(result);
			} catch (error) {
				console.error("Transactions import error:", error);
				sendApiError(res, error);
			}
			return;
		}

		// Manually materialize due recurring occurrences (same logic the cron
		// job runs, scoped to this user so it can also be used in-app).
		if (req.query?.action === "process-recurring") {
			try {
				const result = await processDueRecurringTransactions(userId);
				res.status(200).json(result);
			} catch (error) {
				console.error("Transactions process-recurring error:", error);
				sendApiError(res, error);
			}
			return;
		}

		try {
			const transaction = await createUserTransaction(
				req,
				userId,
				req.body || {},
			);
			res.status(201).json({ transaction });
		} catch (error) {
			console.error("Transactions POST error:", error);
			sendApiError(res, error);
		}
		return;
	}

	res.status(405).json({ error: "Method not allowed" });
}
