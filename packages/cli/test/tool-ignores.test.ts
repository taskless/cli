import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildInstallPlan } from "../src/install/install";
import {
  describeToolIgnores,
  findToolIgnores,
} from "../src/install/tool-ignores";

vi.mock("../src/telemetry", () => ({
  getTelemetry: () =>
    Promise.resolve({ capture: () => {}, shutdown: () => Promise.resolve() }),
  isTelemetryEnabled: () => Promise.resolve(false),
  TELEMETRY_NOTICE: "<telemetry notice>",
  shutdownTelemetry: () => Promise.resolve(),
}));

const { initCommand } = await import("../src/commands/init");

interface RunnableCommand {
  run: (context: {
    args: Record<string, unknown>;
    rawArgs: string[];
  }) => Promise<void>;
}

const skill = { name: "taskless", content: "", metadata: {} } as never;

describe("findToolIgnores", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-tool-ignores-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("is empty when no formatter or linter is detected", async () => {
    const plan = buildInstallPlan([".claude"], [skill]);
    expect(await findToolIgnores(cwd, plan)).toEqual([]);
    expect(describeToolIgnores([])).toBeUndefined();
  });

  it("names .taskless/ for each detected tool, and the stubs for prettier", async () => {
    await writeFile(join(cwd, ".prettierrc"), "{}\n");
    await writeFile(join(cwd, "eslint.config.js"), "export default [];\n");
    await writeFile(join(cwd, "ruff.toml"), "line-length = 100\n");
    const plan = buildInstallPlan([".claude"], [skill]);

    const ignores = await findToolIgnores(cwd, plan);

    expect(ignores).toEqual([
      {
        tool: "prettier",
        file: ".prettierignore",
        patterns: [".taskless/", ".claude/skills/taskless/"],
        snippet: ".taskless/\n.claude/skills/taskless/",
      },
      {
        tool: "eslint",
        file: "eslint.config.js",
        patterns: [".taskless/"],
        snippet: '{ ignores: [".taskless/"] }',
      },
      {
        tool: "ruff",
        file: "ruff.toml",
        patterns: [".taskless"],
        snippet: 'extend-exclude = [".taskless"]',
      },
    ]);
  });

  it("leaves out a tool whose config already mentions .taskless", async () => {
    await writeFile(join(cwd, ".prettierrc"), "{}\n");
    await writeFile(join(cwd, ".prettierignore"), "dist\n.taskless/\n");
    await writeFile(
      join(cwd, "eslint.config.js"),
      'export default [{ ignores: [".taskless/**"] }];\n'
    );
    const plan = buildInstallPlan([], [skill]);

    expect(await findToolIgnores(cwd, plan)).toEqual([]);
  });

  it("does not count black's entry as ruff's", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      "[tool.ruff]\nline-length = 100\n\n[tool.black]\nextend-exclude = '/(\\.taskless)/'\n"
    );
    const plan = buildInstallPlan([], [skill]);

    const ignores = await findToolIgnores(cwd, plan);

    expect(ignores.map((ignore) => ignore.tool)).toEqual(["ruff"]);
  });

  it("points a legacy ESLint config at .eslintignore", async () => {
    await writeFile(join(cwd, ".eslintrc.json"), "{}\n");
    const plan = buildInstallPlan([], [skill]);

    expect(await findToolIgnores(cwd, plan)).toEqual([
      {
        tool: "eslint",
        file: ".eslintignore",
        patterns: [".taskless/"],
        snippet: ".taskless/",
      },
    ]);
  });

  it("prefers the flat config when both are present", async () => {
    await writeFile(join(cwd, ".eslintrc.json"), "{}\n");
    await writeFile(join(cwd, "eslint.config.mjs"), "export default [];\n");
    const plan = buildInstallPlan([], [skill]);

    const [eslint] = await findToolIgnores(cwd, plan);

    expect(eslint?.file).toBe("eslint.config.mjs");
    expect(eslint?.snippet).toBe('{ ignores: [".taskless/"] }');
  });

  it("does not count ruff's entry as black's", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      '[tool.ruff]\nextend-exclude = [".taskless"]\n\n[tool.black]\nline-length = 100\n'
    );
    const plan = buildInstallPlan([], [skill]);

    const ignores = await findToolIgnores(cwd, plan);

    expect(ignores.map((ignore) => ignore.tool)).toEqual(["black"]);
    expect(ignores[0]?.snippet).toBe(
      String.raw`extend-exclude = '/(\.taskless)/'`
    );
  });
});

describe("init reports the ignore entries", () => {
  let cwd: string;
  let home: string;
  let output: string[];

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-init-ignores-"));
    home = await mkdtemp(join(tmpdir(), "taskless-init-ignores-home-"));
    vi.stubEnv("HOME", home);
    await mkdir(join(cwd, ".claude"));
    await writeFile(join(cwd, ".prettierrc"), "{}\n");
    output = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      output.push(String(line));
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  });

  function init(json: boolean) {
    return (initCommand as unknown as RunnableCommand).run({
      args: { dir: cwd, json, anonymous: false },
      rawArgs: [],
    });
  }

  it("prints the patterns to add", async () => {
    await init(false);

    const notice = output.find((line) =>
      line.startsWith("Exclude Taskless's files")
    );
    expect(notice).toContain("  prettier, in .prettierignore:");
    expect(notice).toContain("    .taskless/");
    expect(notice).toContain("    .claude/skills/taskless/");
  });

  it("carries them on the --json envelope", async () => {
    await init(true);

    const envelope = JSON.parse(output.at(-1) ?? "") as {
      ignores: Array<{ tool: string; patterns: string[] }>;
    };
    expect(envelope.ignores).toEqual([
      expect.objectContaining({
        tool: "prettier",
        patterns: [".taskless/", ".claude/skills/taskless/"],
      }),
    ]);
  });

  it("says nothing once the project ignores .taskless", async () => {
    await writeFile(join(cwd, ".prettierignore"), ".taskless/\n.claude/\n");
    await init(false);

    expect(
      output.some((line) => line.startsWith("Exclude Taskless's files"))
    ).toBe(false);
  });
});
