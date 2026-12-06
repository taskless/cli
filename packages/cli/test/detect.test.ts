import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

interface ExecError extends Error {
  stdout?: string;
  stderr?: string;
  code?: number;
}

async function runCli(
  args: string[],
  cwd: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync("node", [binPath, ...args], {
      cwd,
      // Keep detect hermetic: telemetry is best-effort and would otherwise
      // write an anonymous-id file and attempt network I/O on shutdown, which
      // must never be part of detect's offline scan path.
      env: {
        ...process.env,
        DO_NOT_TRACK: "1",
        TASKLESS_TELEMETRY_DISABLED: "1",
      },
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    const error_ = error as ExecError;
    return {
      stdout: error_.stdout ?? "",
      stderr: error_.stderr ?? "",
      exitCode: error_.code ?? 1,
    };
  }
}

interface DetectJson {
  success: boolean;
  linters: {
    name: string;
    evidence: string[];
    customRules?: { count: number | "unknown"; evidence: string[] };
  }[];
  languages: string[];
  ruleStyles: { source: string; description: string }[];
  ci: { name: string; evidence: string[] }[];
  hooks: { name: string; evidence: string[] }[];
  hostTools: {
    name: string;
    present: boolean;
    path?: string;
    applicable: boolean;
    reason?: string;
  }[];
  agent: Record<string, string>;
}

async function detect(cwd: string): Promise<DetectJson> {
  const { stdout, exitCode } = await runCli(
    ["detect", "--json", `--dir=${cwd}`],
    cwd
  );
  expect(exitCode).toBe(0);
  return JSON.parse(stdout.trim()) as DetectJson;
}

function linterNames(result: DetectJson): string[] {
  return result.linters.map((l) => l.name);
}

function customRules(result: DetectJson, name: string) {
  return result.linters.find((l) => l.name === name)?.customRules;
}

function roslynatorEvidence(result: DetectJson): string[] | undefined {
  return result.linters.find((l) => l.name === "roslynator")?.evidence;
}

function customAnalyzer(result: DetectJson) {
  return result.linters.find((l) => l.name === "custom-analyzer");
}

async function writeNested(
  root: string,
  path: string,
  content: string
): Promise<void> {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
}

describe("taskless detect", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-detect-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("detects eslint from a config file", async () => {
    await writeFile(join(cwd, ".eslintrc.json"), "{}", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("eslint");
  });

  it("detects ruff from a pyproject [tool.ruff] table", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      "[tool.ruff]\nline-length = 88\n",
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("ruff");
    expect(result.languages).toContain("Python");
  });

  it("detects rubocop from .rubocop.yml", async () => {
    await writeFile(join(cwd, ".rubocop.yml"), "", "utf8");
    await writeFile(join(cwd, "Gemfile"), "", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("rubocop");
    expect(result.languages).toContain("Ruby");
  });

  it.each([
    ".golangci.yml",
    ".golangci.yaml",
    ".golangci.toml",
    ".golangci.json",
  ])("detects golangci-lint from %s in a Go repo", async (config) => {
    await writeFile(join(cwd, "go.mod"), "module example.com/x\n", "utf8");
    await writeFile(join(cwd, config), "", "utf8");
    const result = await detect(cwd);
    expect(
      result.linters.find((linter) => linter.name === "golangci-lint")?.evidence
    ).toEqual([config]);
    expect(result.languages).toContain("Go");
  });

  // taskless/cli#712: the survey's repository, a golangci-lint v2 config.
  it.each([
    ["v2", 'version: "2"\nlinters:\n  enable:\n    - forbidigo\n    - gosec\n'],
    ["v1", "linters:\n  enable:\n    - forbidigo\n    - gosec\n"],
  ])(
    "detects golangci-lint from a %s config, with no custom-rule count",
    async (_version, config) => {
      await writeFile(
        join(cwd, "go.mod"),
        "module example.com/x\n\ngo 1.24\n",
        "utf8"
      );
      await writeFile(join(cwd, ".golangci.yml"), config, "utf8");
      const result = await detect(cwd);
      const golangci = result.linters.find(
        (linter) => linter.name === "golangci-lint"
      );
      expect(golangci?.evidence).toEqual([".golangci.yml"]);
      expect(golangci?.customRules).toBeUndefined();
    }
  );

  it("reports no linter for a Go repo with no golangci config", async () => {
    await writeFile(join(cwd, "go.mod"), "module example.com/x\n", "utf8");
    const result = await detect(cwd);
    expect(result.linters).toEqual([]);
    expect(result.languages).toContain("Go");
  });

  it("detects phpstan for a PHP repo", async () => {
    await writeFile(join(cwd, "composer.json"), "{}", "utf8");
    await writeFile(join(cwd, "phpstan.neon"), "", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("phpstan");
    expect(result.languages).toContain("PHP");
  });

  it("detects clippy for a Rust repo", async () => {
    await writeFile(join(cwd, "Cargo.toml"), '[package]\nname = "x"\n', "utf8");
    await writeFile(join(cwd, "clippy.toml"), "", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("clippy");
    expect(result.languages).toContain("Rust");
  });

  it("detects biome from biome.json", async () => {
    await writeFile(join(cwd, "biome.json"), "{}", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("biome");
  });

  it("detects oxlint from .oxlintrc.json", async () => {
    await writeFile(join(cwd, ".oxlintrc.json"), "{}", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("oxlint");
    expect(linterNames(result)).not.toContain("eslint");
  });

  it("detects oxlint from a package.json devDependency", async () => {
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ devDependencies: { oxlint: "^1.0.0" } }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("oxlint");
  });

  it("does not report oxlint for an eslint-only repo", async () => {
    await writeFile(join(cwd, ".eslintrc.json"), "{}", "utf8");
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ devDependencies: { eslint: "^9.0.0" } }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("eslint");
    expect(linterNames(result)).not.toContain("oxlint");
  });

  it("detects stylelint from a package.json devDependency", async () => {
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ devDependencies: { stylelint: "^16.0.0" } }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("stylelint");
  });

  it("infers languages from package.json", async () => {
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({
        dependencies: { react: "^18", next: "^14" },
        devDependencies: { typescript: "^5" },
      }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(result.languages).toEqual(
      expect.arrayContaining(["JavaScript", "TypeScript"])
    );
  });

  it("detects ruff from a pyproject [project] dependency", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      '[project]\nname = "x"\ndependencies = ["ruff>=0.4", "requests"]\n',
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("ruff");
    expect(result.languages).toContain("Python");
  });

  it.each([
    [
      "PEP 735 [dependency-groups]",
      '[dependency-groups]\ndev = [{ include-group = "test" }, "ruff>=0.6"]\ntest = ["pytest"]\n',
    ],
    ["[tool.uv] dev-dependencies", '[tool.uv]\ndev-dependencies = ["ruff"]\n'],
    [
      "[tool.pdm.dev-dependencies]",
      '[tool.pdm.dev-dependencies]\nlint = ["ruff==0.6.0"]\n',
    ],
    [
      "a Hatch environment",
      '[tool.hatch.envs.lint]\ndependencies = ["ruff"]\n',
    ],
    [
      "a Poetry dependency group",
      '[tool.poetry.group.dev.dependencies]\nruff = "^0.6"\n',
    ],
  ])(
    "detects ruff installed only as a dev dependency in %s",
    async (_location, toml) => {
      // No [tool.ruff] table: ruff running on its defaults is still a linter.
      await writeFile(
        join(cwd, "pyproject.toml"),
        `[project]\nname = "x"\n\n${toml}`,
        "utf8"
      );
      const result = await detect(cwd);
      expect(linterNames(result)).toContain("ruff");
    }
  );

  it("does not read a Poetry group's name as a dependency", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      '[tool.poetry.group.ruff.dependencies]\npytest = "^8"\n',
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).not.toContain("ruff");
  });

  describe("a linter installed or run the way its ecosystem defaults to", () => {
    // Each fixture is the whole repository: no dedicated config file, which is
    // how these tools usually run.
    it.each([
      [
        "clippy",
        "Cargo.toml [lints.clippy]",
        {
          "Cargo.toml":
            '[package]\nname = "x"\n\n[lints.clippy]\npedantic = "warn"\n',
        },
      ],
      [
        "clippy",
        "Cargo.toml [workspace.lints.clippy]",
        {
          "Cargo.toml":
            '[workspace]\nmembers = []\n\n[workspace.lints.clippy]\nall = "deny"\n',
        },
      ],
      [
        "clippy",
        ".github/workflows/ci.yml (cargo +nightly clippy)",
        {
          "Cargo.toml": '[package]\nname = "x"\n',
          ".github/workflows/ci.yml":
            "jobs:\n  lint:\n    steps:\n      - run: cargo +nightly clippy -- -D warnings\n",
        },
      ],
      [
        "rubocop",
        "dependency rubocop (Gemfile)",
        {
          Gemfile:
            'source "https://rubygems.org"\ngem "rubocop", require: false\n',
        },
      ],
      [
        "standard",
        "dependency standard (Gemfile)",
        { Gemfile: "gem 'standard'\n" },
      ],
      [
        "phpstan",
        "dependency phpstan/phpstan (composer.json)",
        { "composer.json": '{"require-dev":{"phpstan/phpstan":"^2"}}' },
      ],
      [
        "pint",
        "dependency laravel/pint (composer.json)",
        { "composer.json": '{"require-dev":{"laravel/pint":"^1"}}' },
      ],
      [
        "golangci-lint",
        "dependency github.com/golangci/golangci-lint (go.mod)",
        {
          "go.mod":
            "module x\n\ngo 1.24\n\ntool (\n\tgithub.com/golangci/golangci-lint/v2/cmd/golangci-lint\n)\n",
        },
      ],
      [
        "golangci-lint",
        "dependency github.com/golangci/golangci-lint (go.mod)",
        {
          "go.mod":
            "module x\n\ngo 1.24\n\nrequire github.com/golangci/golangci-lint v1.64.8 // indirect\n",
        },
      ],
      [
        "phpstan",
        "dependency phpstan/phpstan (composer.json)",
        { "composer.json": '{"require":{"phpstan/phpstan":"^2"}}' },
      ],
      [
        "swiftlint",
        "dependency github.com/realm/swiftlint (Package.swift)",
        {
          "Package.swift":
            'dependencies: [\n  .package(url: "https://github.com/realm/SwiftLint.git", from: "0.57.0"),\n]\n',
        },
      ],
      [
        "flake8",
        "setup.cfg [flake8]",
        { "setup.cfg": "[flake8]\nmax-line-length = 100\n" },
      ],
      [
        "flake8",
        "tox.ini [flake8]",
        { "tox.ini": "[tox]\n\n[flake8]\nextend-ignore = E203\n" },
      ],
      [
        "ruff",
        "dependency ruff (requirements/dev.txt)",
        { "requirements/dev.txt": "ruff==0.6.0\n" },
      ],
      [
        "ruff",
        "dependency ruff (requirements-dev.txt)",
        { "requirements-dev.txt": "-r requirements.txt\nruff\n" },
      ],
      [
        "ruff",
        ".pre-commit-config.yaml (astral-sh/ruff-pre-commit)",
        {
          ".pre-commit-config.yaml":
            "repos:\n  - repo: https://github.com/astral-sh/ruff-pre-commit\n    hooks:\n      - id: ruff\n",
        },
      ],
      [
        "prettier",
        "package.json (prettier)",
        { "package.json": '{"prettier":{"semi":false}}' },
      ],
      [
        "stylelint",
        "package.json (stylelint)",
        { "package.json": '{"stylelint":{}}' },
      ],
      [
        "prettier",
        "prettier.config.ts",
        { "prettier.config.ts": "export default {};\n" },
      ],
      [
        "eslint",
        "eslint.config.mts",
        { "eslint.config.mts": "export default [];\n" },
      ],
    ])("detects %s from %s", async (name, expected, files) => {
      for (const [path, content] of Object.entries(files)) {
        await mkdir(join(cwd, path, ".."), { recursive: true });
        await writeFile(join(cwd, path), content, "utf8");
      }
      const result = await detect(cwd);
      expect(
        result.linters.find((linter) => linter.name === name)?.evidence
      ).toContain(expected);
    });

    it("reports Python for a repository whose only manifest is a requirements file", async () => {
      await mkdir(join(cwd, "requirements"), { recursive: true });
      await writeFile(join(cwd, "requirements/docs.txt"), "sphinx\n", "utf8");
      const result = await detect(cwd);
      expect(result.languages).toContain("Python");
    });

    it("does not report clippy for a Rust repository that never configures or runs it", async () => {
      // clippy ships with the toolchain, so being Rust is not evidence of it.
      await writeFile(
        join(cwd, "Cargo.toml"),
        '[package]\nname = "x"\n',
        "utf8"
      );
      const result = await detect(cwd);
      expect(linterNames(result)).not.toContain("clippy");
      expect(result.languages).toContain("Rust");
    });

    it.each([
      [
        "a workflow comment and step name",
        ".github/workflows/ci.yml",
        "# TODO: switch to golangci-lint\njobs:\n  test:\n    steps:\n      - name: golangci-lint is not used here\n        run: go test ./...\n",
      ],
      [
        "a commented-out hook command",
        ".husky/pre-commit",
        "#!/bin/sh\n# golangci-lint run\ngo vet ./...\n",
      ],
      [
        "a Jenkinsfile comment",
        "Jenkinsfile",
        "// golangci-lint runs elsewhere\npipeline { stages { stage('t') { steps { sh 'go test ./...' } } } }\n",
      ],
    ])("does not read an invocation from %s", async (_case, path, content) => {
      await mkdir(join(cwd, path, ".."), { recursive: true });
      await writeFile(join(cwd, path), content, "utf8");
      const result = await detect(cwd);
      expect(linterNames(result)).not.toContain("golangci-lint");
    });

    it.each([
      [".gitlab-ci.yml", "lint:\n  script:\n    - golangci-lint run\n"],
      [
        ".circleci/config.yml",
        "jobs:\n  lint:\n    steps:\n      - run:\n          command: golangci-lint run\n",
      ],
      [".husky/pre-commit", "#!/bin/sh\ngolangci-lint run\n"],
      [".githooks/pre-push", "#!/bin/sh\nset -e\ngolangci-lint run\n"],
      [".lintstagedrc", '{"*.go": "golangci-lint run"}'],
      [
        ".husky/pre-commit",
        '#!/bin/sh\necho "checking # lint rules" && golangci-lint run\n',
      ],
      [
        "Jenkinsfile",
        "pipeline { stages { stage('l') { steps { sh \"echo 'see //lint' && golangci-lint run\" } } } }\n",
      ],
    ])("reads an invocation from the commands in %s", async (path, content) => {
      await mkdir(join(cwd, path, ".."), { recursive: true });
      await writeFile(join(cwd, path), content, "utf8");
      const result = await detect(cwd);
      expect(
        result.linters.find((linter) => linter.name === "golangci-lint")
          ?.evidence
      ).toContain(`${path} (golangci-lint)`);
    });

    it("does not read an invocation from a CI config below the root", async () => {
      await mkdir(join(cwd, "vendor-tool/.github/workflows"), {
        recursive: true,
      });
      await writeFile(
        join(cwd, "vendor-tool/.github/workflows/ci.yml"),
        "steps:\n  - run: golangci-lint run\n",
        "utf8"
      );
      const result = await detect(cwd);
      expect(linterNames(result)).not.toContain("golangci-lint");
    });
  });

  it("detects flake8 from a requirements.txt entry", async () => {
    await writeFile(
      join(cwd, "requirements.txt"),
      "# linting\nflake8==7.0.0\nrequests>=2\n",
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("flake8");
    expect(result.languages).toContain("Python");
  });

  it("does not look up a Python linter dependency in package.json", async () => {
    // A node manifest naming `ruff` must not register the Python linter — deps
    // are sourced from the language's own manifest, never conflated.
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ dependencies: { ruff: "^1.0.0" } }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).not.toContain("ruff");
  });

  it("degrades gracefully on a malformed pyproject.toml", async () => {
    // A TOML parse failure drops only the pyproject-derived signal; the file's
    // presence still marks Python and a config file is an independent tell.
    await writeFile(
      join(cwd, "pyproject.toml"),
      "this is = = not valid toml [[[\n",
      "utf8"
    );
    await writeFile(join(cwd, "ruff.toml"), "line-length = 88\n", "utf8");
    const result = await detect(cwd);
    expect(result.success).toBe(true);
    expect(result.languages).toContain("Python");
    expect(linterNames(result)).toContain("ruff");
  });

  it("detects a linter configured in a sub-package (monorepo)", async () => {
    await mkdir(join(cwd, "packages", "api"), { recursive: true });
    await writeFile(
      join(cwd, "packages", "api", ".eslintrc.json"),
      "{}",
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("eslint");
    const eslint = result.linters.find((l) => l.name === "eslint");
    expect(eslint?.evidence).toContain("packages/api/.eslintrc.json");
  });

  it("ignores linter configs inside node_modules", async () => {
    await mkdir(join(cwd, "node_modules", "some-dep"), { recursive: true });
    await writeFile(
      join(cwd, "node_modules", "some-dep", ".eslintrc.json"),
      "{}",
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).not.toContain("eslint");
  });

  it("surfaces the repo's own Taskless rule styles", async () => {
    await mkdir(join(cwd, ".taskless", "rules", "sg"), { recursive: true });
    const result = await detect(cwd);
    expect(
      result.ruleStyles.some((s) => s.source === ".taskless/rules/sg")
    ).toBe(true);
  });

  it("emits a stable JSON shape with only signal keys (no packaged-rule claims)", async () => {
    await writeFile(join(cwd, ".eslintrc.json"), "{}", "utf8");
    const result = await detect(cwd);
    expect(Object.keys(result).toSorted()).toEqual(
      [
        "agent",
        "ci",
        "hooks",
        "hostTools",
        "languages",
        "linters",
        "ruleStyles",
        "success",
      ].toSorted()
    );
    // A linter entry exposes name, evidence, and a count of the repository's
    // own rules, never a rule-name claim.
    for (const linter of result.linters) {
      for (const key of Object.keys(linter)) {
        expect(["customRules", "evidence", "name"]).toContain(key);
      }
    }
  });

  it("detects ast-grep from sgconfig.yml", async () => {
    await writeFile(join(cwd, "sgconfig.yml"), "ruleDirs: []\n", "utf8");
    const result = await detect(cwd);
    expect(result.linters).toContainEqual({
      name: "ast-grep",
      evidence: ["sgconfig.yml"],
    });
    // Polyglot: it says nothing about what the repository is written in.
    expect(result.languages).toEqual([]);
  });

  it("detects vale from .vale.ini", async () => {
    await writeFile(join(cwd, ".vale.ini"), "StylesPath = styles\n", "utf8");
    const result = await detect(cwd);
    expect(result.linters).toContainEqual({
      name: "vale",
      evidence: [".vale.ini"],
    });
  });

  // Taskless writes its own `sgconfig.yml` and `.vale.ini` under `.taskless/`.
  // Reading those as the repository's linters would report every installed
  // repository as already running both.
  it("does not read Taskless's own configuration as the repository's linters", async () => {
    await mkdir(join(cwd, ".taskless"), { recursive: true });
    await writeFile(join(cwd, ".taskless", "sgconfig.yml"), "", "utf8");
    await writeFile(join(cwd, ".taskless", ".vale.ini"), "", "utf8");
    const result = await detect(cwd);
    expect(linterNames(result)).not.toContain("ast-grep");
    expect(linterNames(result)).not.toContain("vale");
  });

  it("reports host tools in a fixed order, and hints only for usable ones", async () => {
    // Not a repository, so neither forge tool can apply here whatever is
    // installed on the machine running the tests.
    const result = await detect(cwd);
    expect(result.hostTools.map((tool) => tool.name)).toEqual([
      "gh",
      "git",
      "jq",
      "glab",
    ]);
    expect(result.hostTools.find((tool) => tool.name === "gh")).toMatchObject({
      applicable: false,
      reason: "this repository has no GitHub origin",
    });
    expect(result.hostTools.find((tool) => tool.name === "glab")).toMatchObject(
      {
        applicable: false,
        reason: "this repository has no GitLab origin",
      }
    );
    expect(Object.keys(result.agent)).not.toContain("gh auth status");
    expect(Object.keys(result.agent)).not.toContain("glab auth status");
  });

  it("does not false-positive a pyproject table on a similarly-prefixed sibling", async () => {
    // `[tool.ruff-lsp]` must NOT be read as the `ruff` tool table.
    await writeFile(
      join(cwd, "pyproject.toml"),
      "[tool.ruff-lsp]\nfoo = 1\n",
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).not.toContain("ruff");
  });

  it("detects ruff from a nested pyproject table ([tool.ruff.lint])", async () => {
    await writeFile(
      join(cwd, "pyproject.toml"),
      '[tool.ruff.lint]\nselect = ["E"]\n',
      "utf8"
    );
    const result = await detect(cwd);
    expect(linterNames(result)).toContain("ruff");
  });

  it("ignores a malformed package.json dependency field without crashing", async () => {
    // `dependencies` as an array (not an object) must not yield bogus deps.
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ dependencies: ["eslint"], devDependencies: null }),
      "utf8"
    );
    const result = await detect(cwd);
    expect(result.success).toBe(true);
    // The array form yields no dependency names, so no dep-based linter.
    expect(linterNames(result)).not.toContain("eslint");
  });

  it("runs successfully with no linters, no network, and no auth", async () => {
    const result = await detect(cwd);
    expect(result.success).toBe(true);
    expect(result.linters).toEqual([]);
  });

  describe("Roslynator in a C# repository", () => {
    const analyzerReference =
      '<Project>\n  <ItemGroup>\n    <PackageReference Include="Roslynator.Analyzers" Version="5.0.1">\n      <PrivateAssets>all</PrivateAssets>\n    </PackageReference>\n  </ItemGroup>\n</Project>\n';

    it("reports C# from a project file, and never Roslynator from that alone", async () => {
      await writeNested(
        cwd,
        "src/App/App.csproj",
        '<Project Sdk="Microsoft.NET.Sdk" />\n'
      );
      const result = await detect(cwd);
      expect(result.languages).toContain("C#");
      expect(linterNames(result)).not.toContain("roslynator");
    });

    it.each([
      [
        "a project PackageReference",
        "src/App/App.csproj",
        analyzerReference,
        "dependency roslynator.analyzers (src/App/App.csproj)",
      ],
      [
        "a shared Directory.Build.props",
        "Directory.Build.props",
        analyzerReference,
        "dependency roslynator.analyzers (Directory.Build.props)",
      ],
      [
        "a GlobalPackageReference in lowercase",
        "Directory.Packages.props",
        '<Project><ItemGroup><GlobalPackageReference Include="roslynator.formatting.analyzers" Version="5.0.1" /></ItemGroup></Project>\n',
        "dependency roslynator.formatting.analyzers (Directory.Packages.props)",
      ],
      [
        "a legacy packages.config",
        "src/App/packages.config",
        '<packages>\n  <package id="Roslynator.Analyzers" version="4.0.0" developmentDependency="true" />\n</packages>\n',
        "dependency roslynator.analyzers (src/App/packages.config)",
      ],
      [
        "a local tool manifest",
        ".config/dotnet-tools.json",
        '{"version":1,"isRoot":true,"tools":{"roslynator.dotnet.cli":{"version":"0.10.0","commands":["roslynator"]}}}\n',
        "dependency roslynator.dotnet.cli (.config/dotnet-tools.json)",
      ],
      [
        "an option key in .editorconfig",
        ".editorconfig",
        "root = true\n\n[*.cs]\nroslynator_use_var = always\n",
        ".editorconfig (roslynator_use_var)",
      ],
      [
        "an analyzer id, capitalized as usually written",
        "src/.editorconfig",
        "[*.cs]\ndotnet_diagnostic.RCS1044.severity = warning\n",
        "src/.editorconfig (dotnet_diagnostic.RCS1044.severity)",
      ],
      [
        "the severity category",
        ".globalconfig",
        "is_global = true\ndotnet_analyzer_diagnostic.category-roslynator.severity = warning\n",
        ".globalconfig (dotnet_analyzer_diagnostic.category-roslynator.severity)",
      ],
      [
        "a committed .roslynatorconfig",
        ".roslynatorconfig",
        "is_global = true\nroslynator_analyzers.enabled_by_default = true\n",
        ".roslynatorconfig",
      ],
      [
        "a CI step that runs it",
        ".github/workflows/ci.yml",
        "jobs:\n  lint:\n    steps:\n      - run: dotnet tool run roslynator analyze App.sln\n",
        ".github/workflows/ci.yml (roslynator analyze)",
      ],
      [
        "a CI step that installs it",
        ".github/workflows/ci.yml",
        "jobs:\n  lint:\n    steps:\n      - run: dotnet tool install -g Roslynator.DotNet.Cli\n",
        ".github/workflows/ci.yml (Roslynator.DotNet.Cli)",
      ],
    ])("reports it from %s", async (_label, path, content, expected) => {
      await writeNested(cwd, path, content);
      const result = await detect(cwd);
      expect(roslynatorEvidence(result)).toContain(expected);
      expect(result.languages).toContain("C#");
    });

    it.each([
      [
        "a commented-out reference",
        "App.csproj",
        '<Project><!-- <PackageReference Include="Roslynator.Analyzers" /> --></Project>\n',
      ],
      [
        "a version pin no project references",
        "Directory.Packages.props",
        '<Project><ItemGroup><PackageVersion Include="Roslynator.Analyzers" Version="5.0.1" /></ItemGroup></Project>\n',
      ],
      [
        "a commented-out key",
        ".editorconfig",
        "[*.cs]\n# roslynator_use_var = always\n; dotnet_diagnostic.RCS1044.severity = none\n",
      ],
      [
        "another analyzer's diagnostic id",
        ".editorconfig",
        "[*.cs]\ndotnet_diagnostic.CA1000.severity = none\ndotnet_diagnostic.SA1000.severity = none\n",
      ],
      [
        "restore output under obj",
        "src/App/obj/Generated.props",
        analyzerReference,
      ],
      ["a malformed tool manifest", "dotnet-tools.json", "{ not json\n"],
    ])("does not report it from %s", async (_label, path, content) => {
      await writeNested(cwd, path, content);
      const result = await detect(cwd);
      expect(linterNames(result)).not.toContain("roslynator");
    });
  });

  describe("other Roslyn analyzers, each its own linter", () => {
    it.each([
      [
        "stylecop",
        "App.csproj",
        '<Project><ItemGroup><PackageReference Include="StyleCop.Analyzers" Version="1.1.118" /></ItemGroup></Project>\n',
        "dependency stylecop.analyzers (App.csproj)",
      ],
      ["stylecop", "src/stylecop.json", "{}\n", "src/stylecop.json"],
      ["stylecop", ".stylecop.json", "{}\n", ".stylecop.json"],
      [
        "stylecop",
        ".editorconfig",
        "[*.cs]\ndotnet_diagnostic.SA1200.severity = none\n",
        ".editorconfig (dotnet_diagnostic.SA1200.severity)",
      ],
      [
        "sonaranalyzer",
        "App.csproj",
        '<Project><ItemGroup><PackageReference Include="SonarAnalyzer.CSharp" Version="10.35.0.4138" /></ItemGroup></Project>\n',
        "dependency sonaranalyzer.csharp (App.csproj)",
      ],
      [
        "sonaranalyzer",
        "SonarLint.xml",
        "<AnalysisInput />\n",
        "SonarLint.xml",
      ],
      [
        "sonaranalyzer",
        ".globalconfig",
        "is_global = true\ndotnet_diagnostic.S107.severity = warning\n",
        ".globalconfig (dotnet_diagnostic.S107.severity)",
      ],
    ])("reports only %s from %s", async (name, path, content, expected) => {
      await writeNested(cwd, path, content);
      const result = await detect(cwd);
      expect(linterNames(result)).toEqual([name]);
      expect(result.linters[0]?.evidence).toContain(expected);
      expect(result.languages).toContain("C#");
    });

    it("reports each analyzer from one shared .editorconfig", async () => {
      await writeNested(
        cwd,
        ".editorconfig",
        "[*.cs]\ndotnet_diagnostic.RCS1044.severity = warning\ndotnet_diagnostic.SA1200.severity = none\ndotnet_diagnostic.S107.severity = none\n"
      );
      expect(linterNames(await detect(cwd))).toEqual([
        "roslynator",
        "stylecop",
        "sonaranalyzer",
      ]);
    });

    it("does not read an SDK analyzer id as any of them", async () => {
      await writeNested(
        cwd,
        ".editorconfig",
        "[*.cs]\ndotnet_diagnostic.CA1000.severity = none\n"
      );
      expect(linterNames(await detect(cwd))).toEqual([]);
    });
  });

  describe("Dart and Flutter", () => {
    it("reports Dart from pubspec.yaml, and never the analyzer from that alone", async () => {
      await writeNested(cwd, "pubspec.yaml", "name: app\n");
      const result = await detect(cwd);
      expect(result.languages).toContain("Dart");
      expect(linterNames(result)).not.toContain("dart-analyzer");
    });

    it("reports Dart and the analyzer for a Flutter app with platform folders", async () => {
      await writeNested(
        cwd,
        "pubspec.yaml",
        "name: app\ndependencies:\n  flutter:\n    sdk: flutter\ndev_dependencies:\n  flutter_lints: ^5.0.0\n"
      );
      await writeNested(
        cwd,
        "analysis_options.yaml",
        "include: package:flutter_lints/flutter.yaml\n"
      );
      await writeNested(cwd, "ios/Gemfile", 'source "https://rubygems.org"\n');
      await writeNested(cwd, "android/build.gradle", "\n");
      const result = await detect(cwd);
      expect(result.languages).toContain("Dart");
      expect(
        result.linters.find((l) => l.name === "dart-analyzer")?.evidence
      ).toEqual([
        "analysis_options.yaml",
        "dependency flutter_lints (pubspec.yaml)",
      ]);
    });

    it.each([
      [
        "a lint set in dev_dependencies",
        "packages/core/pubspec.yaml",
        "name: core\ndev_dependencies:\n  lints: ^5.0.0\n",
        "dependency lints (packages/core/pubspec.yaml)",
      ],
      [
        "very_good_analysis",
        "pubspec.yaml",
        "name: app\ndev_dependencies:\n  very_good_analysis: ^6.0.0\n",
        "dependency very_good_analysis (pubspec.yaml)",
      ],
      [
        "a nested analysis_options.yaml",
        "packages/core/analysis_options.yaml",
        "linter:\n  rules:\n    - avoid_print\n",
        "packages/core/analysis_options.yaml",
      ],
      [
        "a CI step that runs it",
        ".github/workflows/ci.yml",
        "jobs:\n  lint:\n    steps:\n      - run: flutter analyze --fatal-infos\n",
        ".github/workflows/ci.yml (flutter analyze)",
      ],
    ])(
      "reports the analyzer from %s",
      async (_label, path, content, expected) => {
        await writeNested(cwd, path, content);
        const result = await detect(cwd);
        expect(
          result.linters.find((l) => l.name === "dart-analyzer")?.evidence
        ).toContain(expected);
        expect(result.languages).toContain("Dart");
      }
    );

    it.each([
      [
        "a lint set named only in a comment",
        "name: app\n# dev_dependencies:\n#   lints: ^5.0.0\n",
      ],
      ["a malformed pubspec.yaml", "name: [app\n  lints: ^5\n"],
    ])("does not report the analyzer from %s", async (_label, content) => {
      await writeNested(cwd, "pubspec.yaml", content);
      expect(linterNames(await detect(cwd))).not.toContain("dart-analyzer");
    });
  });

  describe("an analyzer project in the repository", () => {
    const analyzerSource =
      "using Microsoft.CodeAnalysis.Diagnostics;\n\n[DiagnosticAnalyzer(LanguageNames.CSharp)]\npublic sealed class NoFooAnalyzer : DiagnosticAnalyzer { }\n\n[Shared, DiagnosticAnalyzer(LanguageNames.CSharp)]\npublic sealed class NoBarAnalyzer : DiagnosticAnalyzer { }\n\n// [DiagnosticAnalyzer(LanguageNames.CSharp)] retired\npublic sealed class Helper { }\n";

    async function writeAnalyzerProject(): Promise<void> {
      await writeNested(
        cwd,
        "analyzers/House.Analyzers/House.Analyzers.csproj",
        '<Project Sdk="Microsoft.NET.Sdk" />\n'
      );
      await writeNested(
        cwd,
        "analyzers/House.Analyzers/Rules/Analyzers.cs",
        analyzerSource
      );
      await writeNested(
        cwd,
        "analyzers/House.Analyzers/bin/Debug/Generated.cs",
        analyzerSource
      );
      await writeNested(
        cwd,
        "src/App/App.csproj",
        '<Project Sdk="Microsoft.NET.Sdk" />\n'
      );
    }

    it.each([
      [
        "Directory.Build.props, through $(MSBuildThisFileDirectory)",
        "Directory.Build.props",
        '<Project>\n  <ItemGroup>\n    <ProjectReference Include="$(MSBuildThisFileDirectory)analyzers\\House.Analyzers\\House.Analyzers.csproj" OutputItemType="Analyzer" ReferenceOutputAssembly="false" />\n  </ItemGroup>\n</Project>\n',
      ],
      [
        "Directory.Build.props, through another property",
        "Directory.Build.props",
        '<Project>\n  <ItemGroup>\n    <ProjectReference Include="$(RepoRoot)analyzers/House.Analyzers/House.Analyzers.csproj" ReferenceOutputAssembly="false" OutputItemType="Analyzer" />\n  </ItemGroup>\n</Project>\n',
      ],
      [
        "a project file, as child metadata",
        "src/App/App.csproj",
        '<Project Sdk="Microsoft.NET.Sdk">\n  <ItemGroup>\n    <ProjectReference Include="..\\..\\analyzers\\House.Analyzers\\House.Analyzers.csproj">\n      <OutputItemType>Analyzer</OutputItemType>\n      <ReferenceOutputAssembly>false</ReferenceOutputAssembly>\n    </ProjectReference>\n  </ItemGroup>\n</Project>\n',
      ],
    ])(
      "reports it from %s, naming the project and counting its analyzers",
      async (_label, path, content) => {
        await writeAnalyzerProject();
        await writeNested(cwd, path, content);
        const result = await detect(cwd);
        expect(customAnalyzer(result)?.evidence).toEqual([
          `analyzer project analyzers/House.Analyzers/House.Analyzers.csproj (${path})`,
        ]);
        expect(customAnalyzer(result)?.customRules).toEqual({
          count: 2,
          evidence: ["analyzers/House.Analyzers (2 analyzers)"],
        });
        expect(result.languages).toContain("C#");
      }
    );

    it("counts a project referenced from several files once", async () => {
      await writeAnalyzerProject();
      const reference =
        '<Project><ItemGroup><ProjectReference Include="..\\..\\analyzers\\House.Analyzers\\House.Analyzers.csproj" OutputItemType="Analyzer" /></ItemGroup></Project>\n';
      await writeNested(cwd, "src/App/App.csproj", reference);
      await writeNested(cwd, "src/Lib/Lib.csproj", reference);
      const result = await detect(cwd);
      expect(customAnalyzer(result)?.evidence).toHaveLength(2);
      expect(customAnalyzer(result)?.customRules?.count).toBe(2);
    });

    it("reports a reference repeated within one file once", async () => {
      await writeAnalyzerProject();
      const reference = String.raw`<ProjectReference Include="..\..\analyzers\House.Analyzers\House.Analyzers.csproj" OutputItemType="Analyzer" />`;
      await writeNested(
        cwd,
        "src/App/App.csproj",
        `<Project><ItemGroup>${reference}${reference}</ItemGroup></Project>\n`
      );
      const result = await detect(cwd);
      expect(customAnalyzer(result)?.evidence).toEqual([
        "analyzer project analyzers/House.Analyzers/House.Analyzers.csproj (src/App/App.csproj)",
      ]);
    });

    it("names the file holding each reference it cannot find", async () => {
      const reference =
        '<Project><ItemGroup><ProjectReference Include="$(AnalyzersRoot)Missing.Analyzers.csproj" OutputItemType="Analyzer" /></ItemGroup></Project>\n';
      await writeNested(cwd, "src/App/App.csproj", reference);
      await writeNested(cwd, "src/Lib/Lib.csproj", reference);
      const result = await detect(cwd);
      expect(
        (customAnalyzer(result)?.customRules?.evidence ?? []).toSorted()
      ).toEqual([
        "$(AnalyzersRoot)Missing.Analyzers.csproj (project not found, src/App/App.csproj)",
        "$(AnalyzersRoot)Missing.Analyzers.csproj (project not found, src/Lib/Lib.csproj)",
      ]);
    });

    it("reports a project it cannot find with an unknown count", async () => {
      await writeNested(
        cwd,
        "Directory.Build.props",
        '<Project><ItemGroup><ProjectReference Include="$(AnalyzersRoot)Missing.Analyzers.csproj" OutputItemType="Analyzer" /></ItemGroup></Project>\n'
      );
      const result = await detect(cwd);
      expect(customAnalyzer(result)).toEqual({
        name: "custom-analyzer",
        evidence: [
          "analyzer project $(AnalyzersRoot)Missing.Analyzers.csproj (Directory.Build.props)",
        ],
        customRules: {
          count: "unknown",
          evidence: [
            "$(AnalyzersRoot)Missing.Analyzers.csproj (project not found, Directory.Build.props)",
          ],
        },
      });
    });

    it.each([
      [
        "an ordinary project reference",
        '<Project><ItemGroup><ProjectReference Include="..\\Lib\\Lib.csproj" /></ItemGroup></Project>\n',
      ],
      [
        "a commented-out analyzer reference",
        '<Project><!-- <ProjectReference Include="..\\Lib\\Lib.csproj" OutputItemType="Analyzer" /> --></Project>\n',
      ],
    ])("does not report it from %s", async (_label, content) => {
      await writeNested(cwd, "src/App/App.csproj", content);
      expect(linterNames(await detect(cwd))).not.toContain("custom-analyzer");
    });
  });

  describe("custom-rule counts", () => {
    it("counts the rules in a house ESLint rule directory", async () => {
      await writeFile(join(cwd, "eslint.config.js"), "export default [];");
      await mkdir(join(cwd, "eslint-rules", "no-foo"), { recursive: true });
      for (const file of [
        "a.js",
        "b.ts",
        "c.mjs",
        "d.cjs",
        "e.js",
        "f.js",
        "index.js",
        "a.test.js",
        "types.d.ts",
        "README.md",
      ]) {
        await writeFile(join(cwd, "eslint-rules", file), "");
      }
      await mkdir(join(cwd, "eslint-rules", "__tests__"));
      const rules = customRules(await detect(cwd), "eslint");
      // Six files and the no-foo rule folder; index, tests, declarations,
      // docs, and the tests folder are not rules.
      expect(rules?.count).toBe(7);
      expect(rules?.evidence).toEqual(["eslint-rules (7 rules)"]);
    });

    it("counts a rule directory beside a nested config from a root run", async () => {
      await writeNested(
        cwd,
        "dashboard/eslint.config.ts",
        'import noFoo from "./eslint-rules/no-foo";\nexport default [{ plugins: { house: { rules: { noFoo } } } }];\n'
      );
      for (const file of ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts"]) {
        await writeNested(cwd, `dashboard/eslint-rules/${file}`, "");
      }
      const result = await detect(cwd);
      const rules = customRules(result, "eslint");
      expect(rules?.count).toBe(6);
      expect(rules?.evidence).toContain("dashboard/eslint-rules (6 rules)");
      expect(result.ruleStyles.map((style) => style.source)).toEqual([
        "dashboard/eslint-rules",
      ]);
    });

    it("counts a root rule directory once beside a root config", async () => {
      await writeFile(join(cwd, "eslint.config.js"), "export default [];");
      await writeNested(cwd, "packages/web/.eslintrc.json", "{}");
      await writeNested(cwd, "eslint-rules/a.js", "");
      const result = await detect(cwd);
      expect(customRules(result, "eslint")).toEqual({
        count: 1,
        evidence: ["eslint-rules (1 rules)"],
      });
      expect(result.ruleStyles.map((style) => style.source)).toEqual([
        "eslint-rules",
      ]);
    });

    // Permissions do not restrict root, and Windows ignores the mode bits.
    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
      "skips an unreadable rule directory instead of failing the scan",
      async () => {
        await writeFile(join(cwd, "eslint.config.js"), "export default [];");
        const directory = join(cwd, "eslint-rules");
        await mkdir(directory);
        await writeFile(join(directory, "a.js"), "");
        await chmod(directory, 0o000);
        try {
          const result = await detect(cwd);
          expect(result.success).toBe(true);
          expect(customRules(result, "eslint")).toEqual({
            count: 0,
            evidence: [],
          });
        } finally {
          await chmod(directory, 0o755);
        }
      }
    );

    it("reports a preset-only ESLint config as zero", async () => {
      await writeFile(
        join(cwd, "eslint.config.js"),
        'import js from "@eslint/js";\nexport default [js.configs.recommended];\n'
      );
      expect(customRules(await detect(cwd), "eslint")).toEqual({
        count: 0,
        evidence: [],
      });
    });

    it("reports a plugin imported from a local file as unknown", async () => {
      await writeFile(
        join(cwd, "eslint.config.js"),
        'import local from "./tools/lint-plugin.js";\nexport default [{ plugins: { local } }];\n'
      );
      const rules = customRules(await detect(cwd), "eslint");
      expect(rules?.count).toBe("unknown");
      expect(rules?.evidence).toEqual([
        "eslint.config.js (plugin imported from a local file)",
      ]);
    });

    it("reports an inline plugin as unknown", async () => {
      await writeFile(
        join(cwd, "eslint.config.mjs"),
        "export default [{ plugins: { house: { rules: { a: { create(context) { return {}; } } } } } }];\n"
      );
      expect(customRules(await detect(cwd), "eslint")?.count).toBe("unknown");
    });

    it("counts Biome plugins across nested configs, reading JSONC", async () => {
      await writeFile(
        join(cwd, "biome.jsonc"),
        '{\n  // house rules\n  "$schema": "https://biomejs.dev/schemas/2.6.2/schema.json",\n  "plugins": ["./a.grit", "./b.grit",],\n}\n'
      );
      await mkdir(join(cwd, "packages", "web"), { recursive: true });
      await writeFile(
        join(cwd, "packages", "web", "biome.json"),
        '{ "root": false, "plugins": ["./c.grit"] }'
      );
      const rules = customRules(await detect(cwd), "biome");
      expect(rules?.count).toBe(3);
      expect(rules?.evidence.toSorted()).toEqual(
        [
          "biome.jsonc (2 plugins)",
          "packages/web/biome.json (1 plugins)",
        ].toSorted()
      );
    });

    it("counts pylint plugins that live in the repository", async () => {
      await writeFile(
        join(cwd, ".pylintrc"),
        "[MAIN]\nload-plugins = house.checkers,\n  pylint.extensions.docparams,\n  pylint_django\n"
      );
      await mkdir(join(cwd, "house"), { recursive: true });
      await writeFile(join(cwd, "house", "checkers.py"), "");
      const rules = customRules(await detect(cwd), "pylint");
      expect(rules).toEqual({
        count: 1,
        evidence: [".pylintrc load-plugins house.checkers"],
      });
    });

    it("does not count pylint's own extensions", async () => {
      await writeFile(
        join(cwd, "pyproject.toml"),
        '[tool.pylint.main]\nload-plugins = ["pylint.extensions.bad_builtin"]\n'
      );
      expect(customRules(await detect(cwd), "pylint")?.count).toBe(0);
    });

    it("counts flake8 local plugins and published entry points", async () => {
      await writeFile(
        join(cwd, ".flake8"),
        "[flake8]\nmax-line-length = 100\n\n[flake8:local-plugins]\nextension =\n  HSE1 = house.flake8:NoFoo\n  HSE2 = house.flake8:NoBar\npaths = ./tools\n"
      );
      await writeFile(
        join(cwd, "pyproject.toml"),
        '[project]\nname = "house"\n\n[project.entry-points."flake8.extension"]\nHSE3 = "house.plugin:NoBaz"\n'
      );
      const rules = customRules(await detect(cwd), "flake8");
      expect(rules?.count).toBe(3);
    });

    it("reports Ruff as zero however it is configured", async () => {
      await writeFile(
        join(cwd, "ruff.toml"),
        '[lint]\nextend-select = ["TID"]\n[lint.flake8-tidy-imports.banned-api]\n"requests.get".msg = "use the client"\n'
      );
      expect(customRules(await detect(cwd), "ruff")).toEqual({
        count: 0,
        evidence: [],
      });
    });

    it("gives no count to a linter that cannot hold a custom rule", async () => {
      await writeFile(join(cwd, ".prettierrc"), "{}");
      expect(customRules(await detect(cwd), "prettier")).toBeUndefined();
    });
  });

  describe("CI systems and commit hooks", () => {
    it("reports both as empty arrays on a bare repository", async () => {
      const result = await detect(cwd);
      expect(result.ci).toEqual([]);
      expect(result.hooks).toEqual([]);
    });

    it("reports each GitHub Actions workflow file as evidence", async () => {
      await mkdir(join(cwd, ".github", "workflows"), { recursive: true });
      await writeFile(join(cwd, ".github/workflows/test.yml"), "", "utf8");
      await writeFile(join(cwd, ".github/workflows/release.yaml"), "", "utf8");
      const result = await detect(cwd);
      expect(result.ci).toEqual([
        {
          name: "github-actions",
          evidence: [
            ".github/workflows/test.yml",
            ".github/workflows/release.yaml",
          ],
        },
      ]);
    });

    it.each([
      ["gitlab-ci", ".gitlab-ci.yml"],
      ["circleci", ".circleci/config.yml"],
      ["jenkins", "Jenkinsfile"],
      ["azure-pipelines", "azure-pipelines.yml"],
      ["bitbucket-pipelines", "bitbucket-pipelines.yml"],
      ["drone", ".drone.yml"],
      ["travis-ci", ".travis.yml"],
    ])("detects %s from %s", async (name, file) => {
      await mkdir(join(cwd, file, ".."), { recursive: true });
      await writeFile(join(cwd, file), "", "utf8");
      const result = await detect(cwd);
      expect(result.ci).toEqual([{ name, evidence: [file] }]);
    });

    it("detects buildkite from its directory", async () => {
      await mkdir(join(cwd, ".buildkite"));
      const result = await detect(cwd);
      expect(result.ci).toEqual([
        { name: "buildkite", evidence: [".buildkite/"] },
      ]);
    });

    it("does not report a CI config below the scan root", async () => {
      await mkdir(join(cwd, "packages", "api"), { recursive: true });
      await writeFile(join(cwd, "packages/api/.gitlab-ci.yml"), "", "utf8");
      const result = await detect(cwd);
      expect(result.ci).toEqual([]);
    });

    it("detects husky and lint-staged from the root package.json", async () => {
      await mkdir(join(cwd, ".husky"));
      await writeFile(
        join(cwd, "package.json"),
        JSON.stringify({
          devDependencies: { husky: "^9.0.0", "lint-staged": "^15.0.0" },
          "lint-staged": { "*": "prettier --check" },
        }),
        "utf8"
      );
      const result = await detect(cwd);
      expect(result.hooks).toEqual([
        {
          name: "husky",
          evidence: [".husky/", "dependency husky (package.json)"],
        },
        {
          name: "lint-staged",
          evidence: [
            "package.json (lint-staged)",
            "dependency lint-staged (package.json)",
          ],
        },
      ]);
    });

    it.each([
      ["lefthook", "lefthook.yml"],
      ["pre-commit", ".pre-commit-config.yaml"],
      ["simple-git-hooks", ".simple-git-hooks.json"],
      ["lint-staged", ".lintstagedrc.json"],
    ])("detects %s from %s", async (name, file) => {
      await writeFile(join(cwd, file), "", "utf8");
      const result = await detect(cwd);
      expect(result.hooks).toEqual([{ name, evidence: [file] }]);
    });

    it("detects plain scripts in .githooks, each as evidence", async () => {
      await writeNested(cwd, ".githooks/pre-commit", "#!/bin/sh\n");
      await writeNested(cwd, ".githooks/commit-msg", "#!/bin/sh\n");
      await mkdir(join(cwd, ".githooks", "lib"));
      const result = await detect(cwd);
      expect(result.hooks).toEqual([
        {
          name: "githooks",
          evidence: [".githooks/commit-msg", ".githooks/pre-commit"],
        },
      ]);
    });

    it("does not report an empty .githooks directory", async () => {
      await mkdir(join(cwd, ".githooks"));
      const result = await detect(cwd);
      expect(result.hooks).toEqual([]);
    });

    it("does not report a hook tool named only by a sub-package", async () => {
      await mkdir(join(cwd, "packages", "web"), { recursive: true });
      await writeFile(
        join(cwd, "packages/web/package.json"),
        JSON.stringify({ devDependencies: { husky: "^9.0.0" } }),
        "utf8"
      );
      const result = await detect(cwd);
      expect(result.hooks).toEqual([]);
    });
  });
});
