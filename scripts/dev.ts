import { spawn } from "child_process";

console.log("Starting Fullstack Development Server...");

const PORT = Number(process.env.PORT) || 3001;

const api = spawn("bun", ["--watch", "api/_server.ts"], {
	stdio: "inherit",
	shell: true,
	env: { ...process.env, PORT: String(PORT) },
});

const vite = spawn("bunx", ["--bun", "vite"], {
	stdio: "inherit",
	shell: true,
});

api.on("close", (code) => {
	vite.kill();
	process.exit(code ?? 0);
});

vite.on("close", (code) => {
	api.kill();
	process.exit(code ?? 0);
});

process.on("SIGINT", () => {
	api.kill();
	vite.kill();
	process.exit();
});

process.on("exit", () => {
	api.kill();
	vite.kill();
});
