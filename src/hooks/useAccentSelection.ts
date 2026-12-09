import { useCallback } from "react";
import { toast } from "sonner";
import { useAccent } from "@/components/system/theme-provider";
import type { AccentName } from "@/components/system/themes";
import { usePreferences } from "@/hooks/usePreferences";

// Shared sequencing across ThemeToggle and Settings so rapid accent clicks
// never let an older failed request roll back a newer selection.
let selectionSeq = 0;
let inFlightCount = 0;
let fallbackAccent: AccentName = "default";

/**
 * Applies an accent selection optimistically and syncs it to user preferences,
 * rolling back the local UI/storage accent if the server save rejects — even
 * when the user had no previous server-saved accent (`undefined`).
 */
export function useAccentSelection() {
	const { accent, setAccent } = useAccent();
	const { savePreferences } = usePreferences();

	const selectAccent = useCallback(
		(value: AccentName) => {
			if (inFlightCount === 0) {
				fallbackAccent = accent;
			}
			const seq = ++selectionSeq;
			inFlightCount += 1;

			setAccent(value);
			savePreferences({ accent: value })
				.then(() => {
					if (seq === selectionSeq) {
						fallbackAccent = value;
					}
				})
				.catch(() => {
					if (seq === selectionSeq) {
						setAccent(fallbackAccent);
					}
					toast.error("Accent couldn't be synced to your account.");
				})
				.finally(() => {
					inFlightCount = Math.max(0, inFlightCount - 1);
				});
		},
		[accent, setAccent, savePreferences],
	);

	return { accent, selectAccent };
}
