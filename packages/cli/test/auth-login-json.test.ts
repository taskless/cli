import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "citty";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import {
  clearPendingLogin,
  type PendingLogin,
  readPendingLogin,
  savePendingLogin,
} from "../src/auth/pending-login";

const { mockedRequestDeviceCode, mockedPollForToken, telemetry } = vi.hoisted(
  () => ({
    mockedRequestDeviceCode: vi.fn(),
    mockedPollForToken: vi.fn(),
    telemetry: {
      capture: vi.fn(),
      identifyAuthenticated: vi.fn(),
      shutdown: () => Promise.resolve(),
    },
  })
);

vi.mock("../src/api/v2", () => ({ whoami: vi.fn() }));
vi.mock("../src/auth/device-flow", () => ({
  deviceFlowProvider: {
    requestDeviceCode: mockedRequestDeviceCode,
    pollForToken: mockedPollForToken,
  },
}));
vi.mock("../src/telemetry", () => ({
  getTelemetry: vi.fn(() => Promise.resolve(telemetry)),
}));

const { authCommand } = await import("../src/commands/auth");

let cwd: string;
let previousToken: string | undefined;
let logSpy: MockInstance<(...data: unknown[]) => void>;

async function run(...args: string[]): Promise<unknown> {
  await runCommand(authCommand, { rawArgs: [...args, `--dir=${cwd}`] });
  const [line] = logSpy.mock.calls.map((call) => String(call[0]));
  return line === undefined ? undefined : JSON.parse(line);
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "taskless-auth-login-json-"));
  previousToken = process.env.TASKLESS_TOKEN;
  delete process.env.TASKLESS_TOKEN;
  process.exitCode = undefined;
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(async () => {
  logSpy.mockRestore();
  vi.resetAllMocks();
  process.exitCode = undefined;
  if (previousToken === undefined) {
    delete process.env.TASKLESS_TOKEN;
  } else {
    process.env.TASKLESS_TOKEN = previousToken;
  }
  await rm(cwd, { recursive: true, force: true });
});

/** What an agent reads from each `auth login --json` step. */
describe("auth login --json", () => {
  it("prints the URL and code of a new login, with its expiry", async () => {
    mockedRequestDeviceCode.mockResolvedValue({
      device_code: "device-1",
      user_code: "ABCD-EFGH",
      verification_uri: "https://taskless.io/device",
      verification_uri_complete: "https://taskless.io/device?code=ABCD-EFGH",
      expires_in: 600,
      interval: 5,
    });
    const envelope = (await run("login", "--json")) as Record<string, unknown>;
    expect(envelope).toMatchObject({
      ok: true,
      status: "pending",
      verificationUrl: "https://taskless.io/device?code=ABCD-EFGH",
      userCode: "ABCD-EFGH",
    });
    expect(Date.parse(String(envelope.expiresAt))).toBeGreaterThan(Date.now());
    expect(process.exitCode).toBeUndefined();
  });

  it("prints authenticated when a pending login is approved", async () => {
    await savePendingLogin(cwd, {
      deviceCode: "device-1",
      userCode: "ABCD-EFGH",
      verificationUrl: "https://taskless.io/device",
      interval: 0,
      expiresAt: Date.now() + 600_000,
    });
    mockedPollForToken.mockResolvedValue({
      status: "success",
      token: { access_token: "fresh-token", token_type: "Bearer" },
    });
    expect(await run("login", "--json")).toEqual({
      ok: true,
      status: "authenticated",
    });
  });

  it("captures cli_authenticated under the identity it just saved", async () => {
    await savePendingLogin(cwd, {
      deviceCode: "device-1",
      userCode: "ABCD-EFGH",
      verificationUrl: "https://taskless.io/device",
      interval: 0,
      expiresAt: Date.now() + 600_000,
    });
    mockedPollForToken.mockResolvedValue({
      status: "success",
      token: { access_token: "fresh-token", token_type: "Bearer" },
    });
    await run("login", "--json");
    expect(telemetry.identifyAuthenticated).toHaveBeenCalledWith("fresh-token");
    expect(telemetry.capture).toHaveBeenCalledWith("cli_authenticated");
    expect(
      telemetry.identifyAuthenticated.mock.invocationCallOrder[0]
    ).toBeLessThan(telemetry.capture.mock.invocationCallOrder[0]!);
  });

  it("prints already_logged_in for TASKLESS_TOKEN", async () => {
    process.env.TASKLESS_TOKEN = "env-token";
    expect(await run("login", "--json")).toEqual({
      ok: true,
      status: "already_logged_in",
      source: "environment",
    });
  });

  it("fails with AUTH_EXPIRED when the code expires", async () => {
    await savePendingLogin(cwd, {
      deviceCode: "device-1",
      userCode: "ABCD-EFGH",
      verificationUrl: "https://taskless.io/device",
      interval: 0,
      expiresAt: Date.now() + 600_000,
    });
    mockedPollForToken.mockResolvedValue({ status: "expired" });
    expect(await run("login", "--json")).toMatchObject({
      ok: false,
      code: "AUTH_EXPIRED",
    });
    expect(process.exitCode).toBe(1);
  });
});

describe("auth login --json after auth logout", () => {
  it("fails with AUTH_REQUIRED and saves no token", async () => {
    await savePendingLogin(cwd, {
      deviceCode: "device-1",
      userCode: "ABCD-EFGH",
      verificationUrl: "https://taskless.io/device",
      interval: 0,
      expiresAt: Date.now() + 600_000,
    });
    // `auth logout` lands while the poll is in flight, then the user approves.
    mockedPollForToken.mockImplementation(async () => {
      await clearPendingLogin(cwd);
      return {
        status: "success",
        token: { access_token: "fresh-token", token_type: "Bearer" },
      };
    });
    expect(await run("login", "--json")).toMatchObject({
      ok: false,
      code: "AUTH_REQUIRED",
      message: expect.stringContaining("cancelled") as unknown,
    });
    expect(process.exitCode).toBe(1);
    await expect(
      access(join(cwd, ".taskless", ".env.local.json"))
    ).rejects.toThrow();
  });
});

describe("auth login (interactive) after auth logout", () => {
  it("fails with AUTH_REQUIRED, saves no token, and captures no login", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedRequestDeviceCode.mockResolvedValue({
      device_code: "device-1",
      user_code: "ABCD-EFGH",
      verification_uri: "https://taskless.io/device",
      expires_in: 600,
      interval: 0,
    });
    // `auth logout` lands while the poll is in flight, then the user approves.
    mockedPollForToken.mockImplementation(async () => {
      await clearPendingLogin(cwd);
      return {
        status: "success",
        token: { access_token: "fresh-token", token_type: "Bearer" },
      };
    });
    try {
      await runCommand(authCommand, { rawArgs: ["login", `--dir=${cwd}`] });
      expect(process.exitCode).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("The login was cancelled")
      );
    } finally {
      errorSpy.mockRestore();
    }
    await expect(
      access(join(cwd, ".taskless", ".env.local.json"))
    ).rejects.toThrow();
    expect(telemetry.identifyAuthenticated).not.toHaveBeenCalled();
    expect(telemetry.capture).not.toHaveBeenCalledWith("cli_authenticated");
  });
});

/** Run an interactive login whose poll ends with `poll`; return stderr lines. */
async function failedLogin(poll: () => Promise<unknown>): Promise<string[]> {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  mockedRequestDeviceCode.mockResolvedValue({
    device_code: "device-1",
    user_code: "ABCD-EFGH",
    verification_uri: "https://taskless.io/device",
    expires_in: 600,
    interval: 0,
  });
  mockedPollForToken.mockImplementation(poll);
  try {
    await runCommand(authCommand, { rawArgs: ["login", `--dir=${cwd}`] });
    return errorSpy.mock.calls.map((call) => String(call[0]));
  } finally {
    errorSpy.mockRestore();
  }
}

/**
 * Each failed interactive login prints one line, the command's. Without
 * --json the error code is not printed, so the shared mapping shows here as
 * the step path's message and remedy.
 */
describe("auth login (interactive) failures", () => {
  it("reports an expired code once, naming a new login as the remedy", async () => {
    const errors = await failedLogin(() =>
      Promise.resolve({ status: "expired" })
    );
    expect(process.exitCode).toBe(1);
    expect(errors).toEqual([
      "Error: The login code expired before it was approved. Run `auth login` again for a new one.",
    ]);
  });

  it("reports a denial once", async () => {
    const errors = await failedLogin(() =>
      Promise.resolve({ status: "denied" })
    );
    expect(process.exitCode).toBe(1);
    expect(errors).toEqual(["Error: Authorization denied."]);
  });

  it("reports a failed request once", async () => {
    const errors = await failedLogin(() =>
      Promise.reject(new Error("socket hang up"))
    );
    expect(process.exitCode).toBe(1);
    expect(errors).toEqual(["Error: socket hang up"]);
  });
});

describe("auth logout", () => {
  it("discards a pending login", async () => {
    const pending: PendingLogin = {
      deviceCode: "device-1",
      userCode: "ABCD-EFGH",
      verificationUrl: "https://taskless.io/device",
      interval: 5,
      expiresAt: Date.now() + 600_000,
    };
    await savePendingLogin(cwd, pending);
    await runCommand(authCommand, { rawArgs: ["logout", `--dir=${cwd}`] });
    expect(await readPendingLogin(cwd)).toBeUndefined();
  });
});
