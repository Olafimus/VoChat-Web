// Vor `npm run dev`: Entwicklungs-Datenbank (docker-compose.dev.yml) starten – und vorher Docker selbst,
// falls es noch nicht läuft. Ohne Postgres-URL in backend/.env (SQLite/PGlite) passiert nichts.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const envFile = join(root, "backend", ".env");
const url = existsSync(envFile) ? (readFileSync(envFile, "utf8").match(/^\s*DATABASE_URL\s*=\s*(\S+)/m)?.[1] ?? "") : "";
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1):41543\b/.test(url)) {
  console.log("[db] backend/.env nutzt nicht die Entwicklungs-Datenbank – kein Docker-Start.");
  process.exit(0);
}

const dockerRunning = () => {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
};

function startDocker() {
  if (process.platform === "win32") {
    const exe = join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe");
    if (!existsSync(exe)) return false;
    spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
    return true;
  }
  if (process.platform === "darwin") {
    spawn("open", ["-a", "Docker"], { detached: true, stdio: "ignore" }).unref();
    return true;
  }
  return false; // Linux: Docker-Dienst läuft normalerweise als Systemdienst
}

if (!dockerRunning()) {
  console.log("[db] Docker läuft nicht – starte Docker …");
  if (!startDocker()) {
    console.error("[db] Docker konnte nicht automatisch gestartet werden. Bitte Docker starten und erneut versuchen.");
    process.exit(1);
  }
  const until = Date.now() + 180_000;
  while (!dockerRunning()) {
    if (Date.now() > until) {
      console.error("[db] Docker ist nach 3 Minuten noch nicht bereit.");
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log("[db] Docker ist bereit.");
}

execFileSync("docker", ["compose", "-f", join(root, "docker-compose.dev.yml"), "up", "-d", "--wait"], { stdio: "inherit" });
console.log("[db] Postgres läuft auf localhost:41543.");
