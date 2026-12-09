import { describe, expect, test } from "bun:test";
import { ACCENT_OPTIONS, isAccentName } from "./themes";

type RGBA = [number, number, number, number];

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const hue = ((h % 360) + 360) % 360;
	const sat = s / 100;
	const light = l / 100;
	const c = (1 - Math.abs(2 * light - 1)) * sat;
	const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
	const m = light - c / 2;
	let r = 0;
	let g = 0;
	let b = 0;
	if (hue < 60) [r, g, b] = [c, x, 0];
	else if (hue < 120) [r, g, b] = [x, c, 0];
	else if (hue < 180) [r, g, b] = [0, c, x];
	else if (hue < 240) [r, g, b] = [0, x, c];
	else if (hue < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	return [r + m, g + m, b + m];
}

function oklchToRgb(L: number, C: number, H: number): [number, number, number] {
	const hRad = (H * Math.PI) / 180;
	const a = C * Math.cos(hRad);
	const b = C * Math.sin(hRad);
	const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = L - 0.0894841775 * a - 1.291485548 * b;
	const l = l_ ** 3;
	const m = m_ ** 3;
	const s = s_ ** 3;
	const gamma = (c: number) => {
		const cl = Math.max(0, Math.min(1, c));
		return cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
	};
	return [
		gamma(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
	];
}

function parseColor(value: string): RGBA {
	let m = value.match(
		/^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?))?\s*\)$/i,
	);
	if (m) {
		const alpha = m[4]
			? m[4].endsWith("%")
				? parseFloat(m[4]) / 100
				: parseFloat(m[4])
			: 1;
		return [...hslToRgb(+m[1], +m[2], +m[3]), alpha];
	}
	m = value.match(
		/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i,
	);
	if (m) {
		const alpha = m[4]
			? m[4].endsWith("%")
				? parseFloat(m[4]) / 100
				: parseFloat(m[4])
			: 1;
		return [...oklchToRgb(+m[1], +m[2], +m[3]), alpha];
	}
	throw new Error(`Unsupported CSS color format in theme test: ${value}`);
}

function composite(fg: RGBA, alpha: number, bg: RGBA): RGBA {
	return [
		fg[0] * alpha + bg[0] * (1 - alpha),
		fg[1] * alpha + bg[1] * (1 - alpha),
		fg[2] * alpha + bg[2] * (1 - alpha),
		1,
	];
}

function luminance(rgb: RGBA): number {
	const lin = rgb
		.slice(0, 3)
		.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
	return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(a: RGBA, b: RGBA): number {
	const l1 = luminance(a);
	const l2 = luminance(b);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractBlock(css: string, selectorRegex: RegExp): Record<string, string> {
	const m = css.match(selectorRegex);
	if (!m) return {};
	const vars: Record<string, string> = {};
	for (const line of m[1].split("\n")) {
		const vm = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
		if (vm) vars[vm[1]] = vm[2].trim();
	}
	return vars;
}

describe("theme tokens and WCAG AA contrast", () => {
	test("keeps ACCENT_OPTIONS, theme-init.js, profile API, and index.css selectors in sync", async () => {
		const css = await Bun.file("src/index.css").text();
		const initScript = await Bun.file("public/theme-init.js").text();
		const profileRoute = await Bun.file("api/_routes/profile.routes.ts").text();

		expect(isAccentName("default")).toBe(true);
		expect(isAccentName("unknown")).toBe(false);

		for (const { value } of ACCENT_OPTIONS) {
			expect(isAccentName(value)).toBe(true);
			expect(profileRoute).toContain(`'${value}'`);
			if (value !== "default") {
				expect(css).toContain(`.theme-${value}:not(.dark)`);
				expect(css).toContain(`.theme-${value}.dark`);
				expect(initScript).toContain(`"theme-${value}"`);
			}
		}
	});

	test("uses zero-specificity :where(.dark, .dark *) for dark custom variant", async () => {
		const css = await Bun.file("src/index.css").text();
		expect(css).toContain("@custom-variant dark (&:where(.dark, .dark *));");
	});

	test("all 14 theme combinations meet WCAG 2.1 AA contrast (>= 4.5:1) on foreground/surface pairs", async () => {
		const css = await Bun.file("src/index.css").text();
		const rootVars = extractBlock(css, /:root\s*\{([\s\S]*?)\n\}/);
		const darkVars = extractBlock(css, /\n\.dark\s*\{([\s\S]*?)\n\}/);

		const themes: Array<[string, Record<string, string>]> = [
			["default-light", rootVars],
			["default-dark", { ...rootVars, ...darkVars }],
		];

		for (const { value } of ACCENT_OPTIONS) {
			if (value === "default") continue;
			const lightBlock = extractBlock(
				css,
				new RegExp(`\\.theme-${value}:not\\(\\.dark\\)\\s*\\{([\\s\\S]*?)\\n\\}`),
			);
			const darkBlock = extractBlock(
				css,
				new RegExp(`\\.theme-${value}\\.dark\\s*\\{([\\s\\S]*?)\\n\\}`),
			);
			themes.push([`${value}-light`, { ...rootVars, ...lightBlock }]);
			themes.push([`${value}-dark`, { ...rootVars, ...darkVars, ...darkBlock }]);
		}

		for (const [name, vars] of themes) {
			const bg = parseColor(vars["--background"]);
			const card = parseColor(vars["--card"]);
			const muted = parseColor(vars["--muted"]);
			const primary = parseColor(vars["--primary"]);
			const primaryFg = parseColor(vars["--primary-foreground"]);
			const destructive = parseColor(vars["--destructive"]);
			const destructiveFg = parseColor(vars["--destructive-foreground"]);
			const sidebar = parseColor(vars["--sidebar"]);
			const sidebarFg = parseColor(vars["--sidebar-foreground"]);
			const sidebarPrimary = parseColor(vars["--sidebar-primary"]);
			const sidebarPrimaryFg = parseColor(vars["--sidebar-primary-foreground"]);

			const checks: Array<[string, number]> = [
				["foreground/background", contrastRatio(parseColor(vars["--foreground"]), bg)],
				["card-foreground/card", contrastRatio(parseColor(vars["--card-foreground"]), card)],
				["muted-foreground/background", contrastRatio(parseColor(vars["--muted-foreground"]), bg)],
				["muted-foreground/muted", contrastRatio(parseColor(vars["--muted-foreground"]), muted)],
				["primary-foreground/primary", contrastRatio(primaryFg, primary)],
				["primary/background", contrastRatio(primary, bg)],
				["primary/card", contrastRatio(primary, card)],
				["primary/primary@10%+card", contrastRatio(primary, composite(primary, 0.1, card))],
				["destructive-foreground/destructive", contrastRatio(destructiveFg, destructive)],
				["destructive/background", contrastRatio(destructive, bg)],
				["destructive/card", contrastRatio(destructive, card)],
				["destructive/destructive@10%+card", contrastRatio(destructive, composite(destructive, 0.1, card))],
				["sidebar-foreground/sidebar", contrastRatio(sidebarFg, sidebar)],
				["sidebar-primary-fg/sidebar-primary", contrastRatio(sidebarPrimaryFg, sidebarPrimary)],
				["income/card", contrastRatio(parseColor(vars["--income"]), card)],
				["income/income@10%+card", contrastRatio(parseColor(vars["--income"]), composite(parseColor(vars["--income"]), 0.1, card))],
				["expense/card", contrastRatio(parseColor(vars["--expense"]), card)],
				["savings/card", contrastRatio(parseColor(vars["--savings"]), card)],
				["investment/card", contrastRatio(parseColor(vars["--investment"]), card)],
				["success/card", contrastRatio(parseColor(vars["--success"]), card)],
				["warning/card", contrastRatio(parseColor(vars["--warning"]), card)],
				["info/card", contrastRatio(parseColor(vars["--info"]), card)],
				["success-fg/success", contrastRatio(parseColor(vars["--success-foreground"]), parseColor(vars["--success"]))],
				["warning-fg/warning", contrastRatio(parseColor(vars["--warning-foreground"]), parseColor(vars["--warning"]))],
				["info-fg/info", contrastRatio(parseColor(vars["--info-foreground"]), parseColor(vars["--info"]))],
			];

			for (const [label, ratio] of checks) {
				expect(ratio, `${name} ${label} ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
			}
		}
	});
});
