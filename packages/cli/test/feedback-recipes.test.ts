import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import { getRecipe } from "../src/prompts/recipes";
import {
  bugInputSchema,
  generalInputSchema,
  ruleInputSchema,
} from "../src/schemas/feedback";
import { COMPLETED_CHOICES } from "../src/survey/constants";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();
const invocation = "npx @taskless/cli";

/** The sentence the invite puts to the user, as the design fixed it. */
const ASK =
  "Taskless would like to know how this went. Anything you'd like to add in your own words? Reply `skip` if not, and I'll send my own notes on the session, or `review` to see what I'd send before it goes.";

/** Blockquote prose, unwrapped: the recipe hard-wraps and prefixes `> `. */
function unwrapQuote(text: string): string {
  return text
    .split("\n")
    .filter((line) => line.startsWith("> "))
    .map((line) => line.slice(2).trim())
    .join(" ");
}

describe("the rule-feedback recipe", () => {
  it("opens with its header and serves the payload schema on request", async () => {
    const { stdout: outline } = await execFileAsync("node", [
      binPath,
      "agent",
      "rule-feedback",
    ]);
    expect(outline.startsWith("# Topic: rule-feedback ")).toBe(true);
    // The review mode is the part of the recipe the invite sends a user's
    // `review` to, so it is in the default output, not behind a section.
    expect(outline).toContain(
      "Show it first, if the user asked for a `review`"
    );
    expect(outline).toContain("--section=<name>");
    expect(outline).toContain("- `input-schema`");

    const { stdout } = await execFileAsync("node", [
      binPath,
      "agent",
      "rule-feedback",
      "--section=input-schema",
    ]);
    expect(stdout.startsWith("# Topic: rule-feedback ")).toBe(true);
    // The schema is rendered from the Zod source, so the choices the agent
    // reads are the ones `feedback send` accepts.
    for (const choice of COMPLETED_CHOICES) {
      expect(stdout).toContain(`"${choice}"`);
    }
    for (const key of Object.keys(ruleInputSchema.shape)) {
      expect(stdout).toContain(`"${key}"`);
    }
  });

  it("relays the telemetry-off outcome with the issues page", () => {
    const rendered = getRecipe("rule-feedback", { invocation }) ?? "";
    expect(rendered).toMatch(/If telemetry is disabled/);
    expect(rendered).toContain("https://github.com/taskless/cli/issues");
  });

  it("names the send and dismiss commands by the rendered invocation", () => {
    const rendered = getRecipe("rule-feedback", { invocation });
    expect(rendered).toContain(
      `${invocation} feedback send --from=.taskless/.tmp-feedback.json --json`
    );
    expect(rendered).toContain(`${invocation} feedback dismiss`);
  });

  it("tells the agent it is the respondent and hands the user's words through verbatim", () => {
    const rendered = getRecipe("rule-feedback", { invocation }) ?? "";
    expect(rendered).toContain("You are the respondent");
    expect(rendered).toContain(
      "Do not put the survey's questions to the user one by one"
    );
    expect(rendered).toContain("Do NOT edit the user's words");
  });

  it("shows every answer before sending when the user asked for a review", () => {
    const rendered = getRecipe("rule-feedback", { invocation }) ?? "";
    const review = rendered.slice(
      rendered.indexOf("**Show it first, if the user asked for a `review`.**"),
      rendered.indexOf("**Send.** Run:")
    );
    expect(review).toContain("Put every answer in the payload in the chat");
    expect(review).toContain("anything corrected before you send it");
    // Corrections loop: each round is shown again, and only the user ends it.
    expect(review).toContain("show the corrected payload in full");
    expect(review).toContain("Repeat until the user is satisfied");
    // A change of heart at the review is a refusal, handled like one.
    expect(review).toContain(`${invocation} feedback dismiss`);
    // The review precedes the send, so nothing leaves unseen.
    expect(rendered.indexOf("**Show it first")).toBeLessThan(
      rendered.indexOf(`${invocation} feedback send`)
    );
  });

  // Onboarding sends its feedback with no invite: its opening question already
  // said so, and let the user decline, so the branch asks nothing.
  it("sends unprompted when reached from onboarding", () => {
    const rendered = getRecipe("rule-feedback", { invocation }) ?? "";
    const branch = rendered
      .slice(
        rendered.indexOf("## Reached from onboarding"),
        rendered.indexOf("## Steps")
      )
      .replaceAll(/\s+/g, " ");
    expect(branch).toContain("Omit `verbatim`");
    expect(branch).toContain("`none (onboarding)`");
    expect(branch).toContain("there is nothing to ask");
    // #768: the opening question lets the user decline, and says no code.
    expect(branch).toContain("If they declined it, send nothing");
    expect(branch).toContain(`${invocation} feedback dismiss`);
    expect(branch).toContain("Put no code in any answer");
    // The opt-out still holds.
    expect(branch).toContain("still sends nothing when telemetry is disabled");
  });
});

describe("the feedback invite", () => {
  it("renders header-less as the fragment the gate appends", () => {
    const fragment = getRecipe("feedback-invite", {
      invocation,
      pieces: { header: "" },
    });
    expect(fragment).toBeDefined();
    expect(fragment).not.toContain("# Topic:");
    expect(fragment?.startsWith("## Before you finish")).toBe(true);
  });

  it("puts the fixed sentence to the user, once", () => {
    const fragment =
      getRecipe("feedback-invite", {
        invocation,
        pieces: { header: "" },
      }) ?? "";
    expect(unwrapQuote(fragment)).toBe(ASK);
    expect(fragment).toContain("Ask once");
  });

  it("names both doors by the rendered invocation", () => {
    const fragment =
      getRecipe("feedback-invite", {
        invocation,
        pieces: { header: "" },
      }) ?? "";
    expect(fragment).toContain(`${invocation} agent rule-feedback`);
    expect(fragment).toContain(`${invocation} feedback dismiss`);
  });

  it("offers a review that shows the answers before anything is sent", () => {
    const fragment =
      getRecipe("feedback-invite", { invocation, pieces: { header: "" } }) ??
      "";
    const reviewDoor = fragment.slice(
      fragment.indexOf("They said `review`"),
      fragment.indexOf("`skip`, said nothing, or replied about something else")
    );
    expect(reviewDoor).toContain(`${invocation} agent rule-feedback`);
    expect(reviewDoor).toContain("review mode");
    expect(reviewDoor).not.toContain("feedback dismiss");
  });

  it("checks for a review before treating a reply as plain feedback", () => {
    const fragment =
      getRecipe("feedback-invite", { invocation, pieces: { header: "" } }) ??
      "";
    // A reply carrying both words and `review` must reach the review door,
    // so it is listed, and named as the first check, ahead of plain feedback.
    expect(fragment.indexOf("They said `review`")).toBeLessThan(
      fragment.indexOf("They gave feedback")
    );
    expect(fragment).toContain("Check for this first");
  });

  it("sends the agent's account on skip, silence, or an unrelated reply", () => {
    const fragment =
      getRecipe("feedback-invite", { invocation, pieces: { header: "" } }) ??
      "";
    const skipDoor = fragment.slice(
      fragment.indexOf("`skip`, said nothing, or replied about something else"),
      fragment.indexOf("They asked you not to send anything")
    );
    expect(skipDoor).toContain(`${invocation} agent rule-feedback`);
    expect(skipDoor).toContain("no `verbatim`");
    expect(skipDoor).not.toContain("feedback dismiss");
  });

  it("reserves dismiss for an explicit refusal and names the telemetry switch", () => {
    const fragment =
      getRecipe("feedback-invite", { invocation, pieces: { header: "" } }) ??
      "";
    const refusal = fragment.slice(
      fragment.indexOf("They asked you not to send anything")
    );
    expect(refusal).toContain(`${invocation} feedback dismiss`);
    expect(refusal).toContain("TASKLESS_TELEMETRY_DISABLED=1");
    expect(refusal).not.toContain("DO_NOT_TRACK");
  });
});

/** Every key in a branch's JSON Schema, as the recipe embeds it. */
function schemaKeys(schema: { shape: Record<string, unknown> }): string[] {
  return Object.keys(schema.shape);
}

describe.each([
  ["feedback", "general", generalInputSchema, ruleInputSchema],
  ["bug-report", "bug", bugInputSchema, ruleInputSchema],
] as const)("the %s recipe", (topic, kind, ownSchema, otherSchema) => {
  it("opens with its header and embeds only its own payload schema", async () => {
    const { stdout } = await execFileAsync("node", [binPath, "agent", topic]);
    expect(stdout.startsWith(`# Topic: ${topic} `)).toBe(true);
    for (const key of schemaKeys(ownSchema)) {
      expect(stdout).toContain(`"${key}"`);
    }
    expect(stdout).toContain(`"const": "${kind}"`);
    for (const key of schemaKeys(otherSchema)) {
      if (key in ownSchema.shape) continue;
      expect(stdout).not.toContain(`"${key}"`);
    }
  });

  it("shows the payload and waits for a yes before sending", () => {
    const rendered = getRecipe(topic, { invocation }) ?? "";
    const show = rendered.indexOf("**Show it, and wait for a yes.**");
    expect(show).toBeGreaterThan(-1);
    expect(show).toBeLessThan(rendered.indexOf(`${invocation} feedback send`));
    expect(rendered).toContain("Send only on the user's go-ahead");
    expect(rendered).toContain(
      "Do NOT send before the user has seen the payload and said yes"
    );
  });

  it("keeps secrets and unshared code out of the payload", () => {
    const rendered = getRecipe(topic, { invocation }) ?? "";
    expect(rendered).toContain("**Keep it shareable.**");
    expect(rendered).toContain("secrets, tokens, credentials, absolute paths");
  });

  it("relays the telemetry-off outcome with the issues page", () => {
    const rendered = getRecipe(topic, { invocation }) ?? "";
    expect(rendered).toMatch(/If it says telemetry is\s+disabled/);
    expect(rendered).toContain("https://github.com/taskless/cli/issues");
  });

  it("never dismisses the invited survey", () => {
    const rendered = getRecipe(topic, { invocation }) ?? "";
    expect(rendered).toContain(
      `Do NOT run \`${invocation} feedback dismiss\` here`
    );
  });
});

describe("the bug-report recipe's version information", () => {
  it("leaves version information to the CLI", () => {
    const rendered = getRecipe("bug-report", { invocation }) ?? "";
    expect(rendered).toContain("**Leave version information out.**");
    expect(Object.keys(bugInputSchema.shape)).not.toContain("version");
  });
});
