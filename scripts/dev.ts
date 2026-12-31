import { spawn } from "child_process";

console.log("Starting Fullstack Development Server...");

const PORT = Number(process.env.PORT) || 3001;

const api = spawn("bun", ["--watch", "api/_server.ts"], {
	stdio: "inherit",
	env: { ...process.env, PORT: String(PORT) },
});

const vite = spawn("bunx", ["--bun", "vite"], {
	stdio: "inherit",
	shell: process.platform === "win32",
});

function killTree(proc: ReturnType<typeof spawn>) {
	if (!proc.pid) return;
	if (process.platform === "win32") {
		spawn("taskkill", ["/pid", String(proc.pid), "/t", "/f"], { stdio: "ignore" });
	} else {
		proc.kill();
	}
}

api.on("close", (code) => {
	killTree(vite);
	process.exit(code ?? 0);
});

vite.on("close", (code) => {
	killTree(api);
	process.exit(code ?? 0);
});

process.on("SIGINT", () => {
	killTree(api);
	killTree(vite);
	process.exit();
});

process.on("exit", () => {
	killTree(api);
	killTree(vite);
});
