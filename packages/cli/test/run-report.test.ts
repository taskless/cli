import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunReportBody } from "../src/api/v2";
import {
  buildRunReport,
  resolveGitState,
  sendRunReport,
  type CheckRunFacts,
} from "../src/rules/run-report";
import { CLI_VERSION, CLI_VERSION_HEADER } from "../src/version";
import { builtCli } from "./support/built-cli";
import { migrateFixture } from "./support/current-project";

const execFileAsync = promisify(execFile);

const REPO = "https://github.com/__taskless_test__/widgets";
const ORG_ID = "00000000-0000-4000-8000-00000000abcd";
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

const FACTS: CheckRunFacts = {
  exitCode: 1,
  durationMs: 1234.6,
  ruleCount: 3,
  summary: {
    total: 2,
    files: 1,
    severities: { error: 1, warning: 1, info: 0, hint: 0 },
    rules: [
      {
        engine: "sg",
        ruleId: "no-console",
        total: 2,
        files: 1,
        severities: { error: 1, warning: 1, info: 0, hint: 0 },
      },
    ],
  },
  suppressed: { total: 0, rules: [] },
  scope: { diff: true, rules: false },
};

const WHOAMI = {
  user: "someone",
  orgs: [
    {
      id: ORG_ID,
      name: "__taskless_test__",
      installationId: 1,
      orgId: 1,
      url: "https://github.com/__taskless_test__",
      source: "github",
    },
  ],
};

async function gitRepository(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "tskl-run-report-"));
  await execFileAsync("git", ["init", "-b", "feature/x"], { cwd: directory });
  await execFileAsync("git", ["remote", "add", "origin", `${REPO}.git`], {
    cwd: directory,
  });
  return directory;
}

describe("buildRunReport", () => {
  it("counts ignored findings apart, once the service takes the field", () => {
    const suppressed = {
      total: 2,
      rules: [{ engine: "sg" as const, ruleId: "no-eval", total: 2 }],
    };
    const context = { orgId: 1, repositoryUrl: REPO, runId: "run", git: {} };
    const facts = { ...FACTS, suppressed };

    const held = buildRunReport(facts, context);
    expect(held).not.toHaveProperty("suppressed");

    const sent = buildRunReport(facts, { ...context, sendSuppressed: true });
    expect(sent.suppressed).toEqual(suppressed);
    expect(sent.summary).toEqual(FACTS.summary);

    // A run that ignored nothing says nothing.
    expect(
      buildRunReport(FACTS, { ...context, sendSuppressed: true })
    ).not.toHaveProperty("suppressed");
  });

  it("carries the server's fields, and only counts", () => {
    const body = buildRunReport(FACTS, {
      orgId: ORG_ID,
      repositoryUrl: REPO,
      runId: "11111111-1111-4111-8111-111111111111",
      git: { commit: "abc123", branch: "main" },
      environment: { ci: true, provider: "github-actions" },
    });
    expect(body).toEqual({
      orgId: ORG_ID,
      repositoryUrl: REPO,
      runId: "11111111-1111-4111-8111-111111111111",
      cliVersion: CLI_VERSION,
      environment: { ci: true, provider: "github-actions" },
      git: { commit: "abc123", branch: "main" },
      scope: { diff: true, rules: false },
      exitCode: 1,
      durationMs: 1235,
      ruleCount: 3,
      summary: FACTS.summary,
    } satisfies RunReportBody);
  });

  it("omits `git` when neither commit nor branch is known, and always sends `ci`", () => {
    const body = buildRunReport(FACTS, {
      orgId: ORG_ID,
      repositoryUrl: REPO,
      runId: "11111111-1111-4111-8111-111111111111",
      git: {},
      environment: { ci: false },
    });
    expect(body).not.toHaveProperty("git");
    expect(body.environment).toEqual({ ci: false });
  });
});

describe("resolveGitState", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await gitRepository();
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("names the branch of an unborn HEAD and no commit", async () => {
    expect(await resolveGitState(directory, {})).toEqual({
      branch: "feature/x",
    });
  });

  it("names the commit, and the CI branch for a detached HEAD", async () => {
    await execFileAsync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--allow-empty",
        "-m",
        "x",
      ],
      { cwd: directory }
    );
    await execFileAsync("git", ["checkout", "--detach"], { cwd: directory });
    const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
      cwd: directory,
    });
    expect(
      await resolveGitState(directory, { GITHUB_REF_NAME: "release" })
    ).toEqual({ commit: stdout.trim(), branch: "release" });
  });
});

describe("sendRunReport", () => {
  const saved = { ...process.env };
  let directory: string;
  let runs: Request[];
  let bodies: RunReportBody[];
  let answerRuns: () => Promise<Response>;

  beforeEach(async () => {
    directory = await gitRepository();
    process.env.TASKLESS_API_URL = "https://example.invalid/cli";
    process.env.TASKLESS_TOKEN = "tok";
    delete process.env.CI;
    delete process.env.GITHUB_ACTIONS;
    runs = [];
    bodies = [];
    answerRuns = () =>
      Promise.resolve(Response.json({ runId: "x", recorded: true }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname === "/cli/api/v2/whoami") {
          return Response.json(WHOAMI);
        }
        runs.push(request);
        bodies.push((await request.clone().json()) as RunReportBody);
        return answerRuns();
      })
    );
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    process.env = { ...saved };
    await rm(directory, { recursive: true, force: true });
  });

  it("posts the report to /cli/api/v2/runs with the token and the CLI version", async () => {
    const outcome = await sendRunReport(directory, FACTS);
    expect(outcome).toEqual({
      status: "ok",
      data: { runId: "x", recorded: true },
    });
    expect(runs).toHaveLength(1);
    const request = runs[0]!;
    expect(request.method).toBe("POST");
    expect(new URL(request.url).pathname).toBe("/cli/api/v2/runs");
    expect(request.headers.get("authorization")).toBe("Bearer tok");
    expect(request.headers.get(CLI_VERSION_HEADER)).toBe(CLI_VERSION);
    expect(request.headers.get("content-type")).toBe("application/json");

    const body = bodies[0]!;
    expect(body.runId).toMatch(UUID);
    expect(body).toEqual({
      orgId: ORG_ID,
      repositoryUrl: REPO,
      runId: body.runId,
      cliVersion: CLI_VERSION,
      environment: { ci: false },
      git: { branch: "feature/x" },
      scope: { diff: true, rules: false },
      exitCode: 1,
      durationMs: 1235,
      ruleCount: 3,
      summary: FACTS.summary,
    });
  });

  it("is sent with the anonymous telemetry turned off: it is not telemetry", async () => {
    process.env.TASKLESS_TELEMETRY_DISABLED = "1";
    await sendRunReport(directory, FACTS);
    expect(runs).toHaveLength(1);
  });

  it("sends nothing when logged out", async () => {
    delete process.env.TASKLESS_TOKEN;
    expect(await sendRunReport(directory, FACTS)).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("retries a transient failure once, with the same runId", async () => {
    answerRuns = () =>
      Promise.resolve(Response.json({ error: "x" }, { status: 503 }));
    const outcome = await sendRunReport(directory, FACTS);
    expect(outcome?.status).toBe("unavailable");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.runId).toBe(bodies[0]!.runId);
  });

  it.each([
    [
      "a validation error",
      () => Response.json({ error: "validation_error" }, { status: 400 }),
    ],
    [
      "a rejected token",
      () => Response.json({ error: "unauthorized" }, { status: 401 }),
    ],
    ["a body that is not JSON", () => new Response("<html>", { status: 200 })],
  ])(
    "resolves without throwing on %s, and does not retry it",
    async (_name, make) => {
      answerRuns = () => Promise.resolve(make());
      await expect(sendRunReport(directory, FACTS)).resolves.toBeDefined();
      expect(bodies).toHaveLength(1);
    }
  );

  it("resolves without throwing when the network fails", async () => {
    answerRuns = () => Promise.reject(new TypeError("fetch failed"));
    const outcome = await sendRunReport(directory, FACTS);
    expect(outcome?.status).toBe("unavailable");
  });

  it("gives up when the service does not answer in time", async () => {
    answerRuns = () => new Promise<Response>(() => {});
    const started = Date.now();
    expect(
      await sendRunReport(directory, FACTS, { timeoutMs: 100 })
    ).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

// --- End to end, through the built CLI ---

const STATIC_RULE = [
  "id: no-console",
  "language: typescript",
  "severity: error",
  "rule:",
  "  pattern: console.log($$$A)",
  "message: avoid console.log",
  "",
].join("\n");

interface MockService {
  apiUrl: string;
  reports: RunReportBody[];
  close: () => Promise<void>;
}

/** A service whose reconcile is down and whose run log answers `runsStatus`. */
function startService(runsStatus: number): Promise<MockService> {
  const reports: RunReportBody[] = [];
  const server: Server = createServer((request, response) => {
    if (request.method === "POST" && request.url === "/cli/api/v2/runs") {
      let raw = "";
      request.on("data", (chunk: Buffer) => (raw += chunk.toString()));
      request.on("end", () => {
        reports.push(JSON.parse(raw) as RunReportBody);
        response.writeHead(runsStatus, { "content-type": "application/json" });
        response.end(
          JSON.stringify(
            runsStatus === 200 ? { runId: "x", recorded: true } : { error: "x" }
          )
        );
      });
      return;
    }
    response.writeHead(404, { "content-type": "application/json" }).end("{}");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        apiUrl: `http://127.0.0.1:${String(port)}/cli`,
        reports,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

describe("check: the run report", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "tskl-run-report-check-"));
    const rules = join(directory, ".taskless", "sg", "rules");
    await mkdir(rules, { recursive: true });
    await writeFile(join(rules, "no-console.yml"), STATIC_RULE, "utf8");
    await writeFile(join(directory, "src.ts"), 'console.log("hi");\n', "utf8");
    await execFileAsync("git", ["init", "-b", "main"], { cwd: directory });
    await execFileAsync("git", ["remote", "add", "origin", `${REPO}.git`], {
      cwd: directory,
    });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function check(
    runsStatus: number,
    arguments_: string[],
    env: Record<string, string | undefined>
  ) {
    const args = ["check", `--dir=${directory}`, ...arguments_];
    await migrateFixture(args);
    const service = await startService(runsStatus);
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      TASKLESS_API_URL: service.apiUrl,
      ...env,
    };
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete environment[key];
    }
    try {
      const { stdout, stderr, exitCode } = await execFileAsync(
        "node",
        [builtCli(), ...args],
        { env: environment }
      ).then(
        (result) => ({ ...result, exitCode: 0 }),
        (error: { stdout: string; stderr: string; code: number }) => ({
          stdout: error.stdout,
          stderr: error.stderr,
          exitCode: error.code,
        })
      );
      return { stdout, stderr, exitCode, reports: service.reports };
    } finally {
      await service.close();
    }
  }

  it("reports an authenticated run with the `--json` summary and exit code", async () => {
    const run = await check(200, ["--json", "--rule=no-console"], {
      TASKLESS_TOKEN: "fake.token",
      TASKLESS_TELEMETRY_DISABLED: "1",
    });
    expect(run.reports).toHaveLength(1);
    const report = run.reports[0]!;
    const output = JSON.parse(run.stdout.trim().split("\n").at(-1)!) as {
      summary: unknown;
    };
    expect(report.summary).toEqual(output.summary);
    expect(report.summary.total).toBeGreaterThan(0);
    expect(report.exitCode).toBe(run.exitCode);
    expect(report.ruleCount).toBe(1);
    expect(report.scope).toEqual({ diff: false, rules: true });
    expect(report.repositoryUrl).toBe(REPO);
    expect(report.runId).toMatch(UUID);
    expect(typeof report.environment.ci).toBe("boolean");
    expect(report.git).toEqual({ branch: "main" });
    // Counts only: no path or message anywhere in the body.
    expect(JSON.stringify(report)).not.toContain("src.ts");
    expect(JSON.stringify(report)).not.toContain("avoid console.log");
  });

  it("a failing report changes neither the output nor the exit code", async () => {
    const env = { TASKLESS_TOKEN: "fake.token" };
    const ok = await check(200, ["--json"], env);
    const failing = await check(500, ["--json"], env);
    expect(failing.reports.length).toBeGreaterThan(0);
    expect(failing.exitCode).toBe(ok.exitCode);
    expect(failing.stdout).toBe(ok.stdout);
    expect(failing.stderr).toBe(ok.stderr);
  });

  it("reports a run without `--json`, and computes its summary", async () => {
    const run = await check(200, [], { TASKLESS_TOKEN: "fake.token" });
    expect(run.reports).toHaveLength(1);
    expect(run.reports[0]!.summary.rules.map((rule) => rule.ruleId)).toEqual([
      "no-console",
    ]);
  });

  it.each([
    ["logged out", [], { TASKLESS_TOKEN: undefined }],
    ["`--local`", ["--local"], { TASKLESS_TOKEN: "fake.token" }],
  ])("sends nothing %s", async (_name, arguments_, env) => {
    const run = await check(200, arguments_, {
      ...env,
      XDG_CONFIG_HOME: directory,
    });
    expect(run.reports).toHaveLength(0);
  });
});
