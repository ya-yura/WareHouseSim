import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const reportJsonPath = path.resolve(process.cwd(), "docs", "dr-rehearsal-report.json");
const reportMarkdownPath = path.resolve(process.cwd(), "docs", "dr-rehearsal-report.md");
const restoreDatabase = "sklad_start_restore_check";

async function runDocker(args, options = {}) {
  return execFileAsync("docker", args, {
    cwd: process.cwd(),
    maxBuffer: 32 * 1024 * 1024,
    ...options
  });
}

async function runDockerWithInput(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile("docker", args, {
      cwd: process.cwd(),
      maxBuffer: 32 * 1024 * 1024
    });

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(new Error(stderr || stdout || `docker ${args.join(" ")} failed with code ${code}`));
    });

    child.stdin?.end(input);
  });
}

async function writeReport(result) {
  await fs.writeFile(reportJsonPath, JSON.stringify(result, null, 2), "utf-8");

  const markdown = [
    "# DR Rehearsal Report",
    "",
    `- Date: ${result.date}`,
    `- Status: ${result.status}`,
    `- Restore database: ${result.restoreDatabase}`,
    `- Backup bytes: ${result.backupBytes}`,
    `- Elapsed seconds: ${result.elapsedSeconds}`,
    `- Applied migrations in restored DB: ${result.migrationsApplied}`,
    `- Sample active users in restored DB: ${result.activeUsers}`,
    "",
    "## Notes",
    "",
    result.error ? `- Error: ${result.error}` : "- Backup, restore and verification completed successfully."
  ].join("\n");

  await fs.writeFile(reportMarkdownPath, `${markdown}\n`, "utf-8");
}

const startedAt = Date.now();

try {
  const backup = await runDocker([
    "compose",
    "exec",
    "-T",
    "postgres",
    "sh",
    "-lc",
    "pg_dump -U postgres -d sklad_start"
  ]);

  await runDocker([
    "compose",
    "exec",
    "-T",
    "postgres",
    "sh",
    "-lc",
    `dropdb -U postgres --if-exists ${restoreDatabase} && createdb -U postgres ${restoreDatabase}`
  ]);

  await runDockerWithInput(
    ["compose", "exec", "-T", "postgres", "sh", "-lc", `psql -U postgres -d ${restoreDatabase}`],
    backup.stdout
  );

  const migrations = await runDocker([
    "compose",
    "exec",
    "-T",
    "postgres",
    "sh",
    "-lc",
    `psql -U postgres -d ${restoreDatabase} -t -A -c "select count(*) from schema_migrations"`
  ]);

  const activeUsers = await runDocker([
    "compose",
    "exec",
    "-T",
    "postgres",
    "sh",
    "-lc",
    `psql -U postgres -d ${restoreDatabase} -t -A -c "select count(*) from users where status = 'active'"`
  ]);

  await runDocker([
    "compose",
    "exec",
    "-T",
    "postgres",
    "sh",
    "-lc",
    `dropdb -U postgres --if-exists ${restoreDatabase}`
  ]);

  const result = {
    date: new Date().toISOString(),
    status: "PASS",
    restoreDatabase,
    backupBytes: Buffer.byteLength(backup.stdout, "utf-8"),
    elapsedSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
    migrationsApplied: Number(migrations.stdout.trim() || 0),
    activeUsers: Number(activeUsers.stdout.trim() || 0),
    error: null
  };

  await writeReport(result);
  console.log("DR rehearsal passed.");
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const result = {
    date: new Date().toISOString(),
    status: "FAIL",
    restoreDatabase,
    backupBytes: 0,
    elapsedSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
    migrationsApplied: 0,
    activeUsers: 0,
    error: error instanceof Error ? error.message : "Unknown DR rehearsal error"
  };

  await writeReport(result);
  console.error(error);
  process.exitCode = 1;
}
