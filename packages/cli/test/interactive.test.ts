import { describe, expect, it } from "vitest";

import {
  getWizardHint,
  nonInteractivePreamble,
  shouldLaunchWizard,
  wizardBlocker,
} from "../src/util/interactive";

describe("shouldLaunchWizard", () => {
  const tty = { stdoutIsTTY: true, stdinIsTTY: true };

  it("launches on a terminal with both streams attached", () => {
    expect(shouldLaunchWizard({ ...tty, ci: undefined })).toBe(true);
  });

  it.each([
    ["stdout piped", { stdoutIsTTY: false, stdinIsTTY: true }],
    ["stdin piped", { stdoutIsTTY: true, stdinIsTTY: false }],
    ["neither known", { stdoutIsTTY: undefined, stdinIsTTY: undefined }],
  ])("refuses when %s", (_, streams) => {
    expect(shouldLaunchWizard({ ...streams, ci: undefined })).toBe(false);
  });

  it.each(["true", "1"])(
    "refuses under CI=%s even on a pseudo-terminal",
    (ci) => {
      // `docker run -it` and pty-allocating runners report a TTY on both
      // streams with nobody behind them. This is the guard `init` used to
      // carry, and the one a spawned-CLI test can never exercise.
      expect(shouldLaunchWizard({ ...tty, ci })).toBe(false);
    }
  );

  it.each(["", "0", "false", "yes"])("does not treat CI=%j as CI", (ci) => {
    // Narrow on purpose, and narrower than the telemetry classifier: that
    // one asks what a run IS, this one decides whether to prompt, and they
    // are allowed to disagree. Only the two spellings the old guard read.
    expect(shouldLaunchWizard({ ...tty, ci })).toBe(true);
  });
});

describe("wizardBlocker", () => {
  it("names CI before the TTYs, so a terminal with CI set is told about CI", () => {
    expect(
      wizardBlocker({ stdoutIsTTY: true, stdinIsTTY: true, ci: "true" })
    ).toBe("ci");
    expect(
      wizardBlocker({ stdoutIsTTY: false, stdinIsTTY: false, ci: "1" })
    ).toBe("ci");
  });

  it("names a missing TTY when CI is not set", () => {
    expect(
      wizardBlocker({ stdoutIsTTY: true, stdinIsTTY: false, ci: undefined })
    ).toBe("no-tty");
  });

  it("is undefined exactly when the wizard launches", () => {
    expect(
      wizardBlocker({ stdoutIsTTY: true, stdinIsTTY: true, ci: undefined })
    ).toBeUndefined();
  });
});

describe("nonInteractivePreamble", () => {
  const base = { prefix: "npx @taskless/cli", recipes: "npx @taskless/cli" };

  it("tells a CI run that CI is why the wizard did not start", () => {
    const text = nonInteractivePreamble({ ...base, blocker: "ci", ci: "1" });
    expect(text).toContain("non-interactive context detected");
    expect(text).toContain("`CI=1`");
    expect(text).not.toContain("run from a terminal");
  });

  it("tells a piped run to use a terminal", () => {
    const text = nonInteractivePreamble({
      ...base,
      blocker: "no-tty",
      ci: undefined,
    });
    expect(text).toContain("For interactive install, run from a terminal.");
    expect(text).toContain("`npx @taskless/cli init`");
  });
});

describe("getWizardHint", () => {
  it("names the bare command that opens the wizard", () => {
    expect(getWizardHint("npx @taskless/cli")).toContain(
      "run `npx @taskless/cli` with no arguments"
    );
  });
});
