import { resolve } from "node:path";
import process from "node:process";
import { defineCommand } from "citty";

import { ZodError } from "zod";

import {
  identityFailureCode,
  resolveIdentity,
  type Identity,
} from "../auth/identity";
import { describeRefusal, stripControlCharacters } from "../api/refusal";
import {
  isRequestId,
  iterateRule,
  retryAdvice,
  submitRequest,
  upgradeRequiredMessage,
  type V2Outcome,
} from "../api/v2";
import { rejectedTokenRemedy } from "../auth/token";
import { ensureSchema } from "../filesystem/directory";
import { readRuleMetaFile, deleteRuleFiles } from "../rules/files";
import {
  awaitRequest,
  deliverRevisions,
  orgNotFoundMessage,
  requestErrorText,
  type Delivered,
} from "../rules/generate";
import { listRuleIds } from "../rules/engines";
import { ENGINES, RULES_DIRECTORY, TASKLESS_DIRECTORY } from "../rules/layout";
import { unsupportedMessage } from "../rules/unsupported";
import {
  inputSchema as createInputSchema,
  outputSchema as createOutputSchema,
} from "../schemas/rules-create";
import {
  inputSchema as improveInputSchema,
  outputSchema as improveOutputSchema,
} from "../schemas/rules-improve";
import { outputSchema as listOutputSchema } from "../schemas/rules-list";
import { outputSchema as metaOutputSchema } from "../schemas/rules-meta";
import { outputSchema as recoverOutputSchema } from "../schemas/rules-recover";
import { outputSchema as revisionsOutputSchema } from "../schemas/rules-revisions";
import {
  beginRestore,
  describeRevisions,
  restore,
  revisions,
  rollback,
  type Recovered,
} from "../rules/recover";
import { getTelemetry } from "../telemetry";
import { CLIError } from "../util/cli-error";
import { formatZodIssues, readJsonInput } from "../util/json-input";
import { type CLIErrorCode, writeJsonError } from "../types/errors";
import { getCliPrefix } from "../util/package-manager";
import { isLocalMode, localModeFlags } from "../util/local-flag";

/** Why submitting a request or an iteration failed, as a message and a code. */
function describeSubmitFailure(
  outcome: Exclude<V2Outcome<unknown, string>, { status: "ok" }>,
  ruleId?: string
): { message: string; code: CLIErrorCode } {
  switch (outcome.status) {
    case "unauthorized": {
      return {
        message: `Authentication was rejected. ${rejectedTokenRemedy()}`,
        code: "AUTH_REQUIRED",
      };
    }
    case "upgrade_required": {
      return {
        message: upgradeRequiredMessage(),
        code: "CLI_UPGRADE_REQUIRED",
      };
    }
    case "unavailable": {
      return {
        message: `Request submission failed: ${outcome.reason}.${retryAdvice(outcome)}`,
        code: "NETWORK_ERROR",
      };
    }
    case "refused": {
      return {
        message: describeRefusal(outcome.refusal),
        code: "NETWORK_ERROR",
      };
    }
    case "error": {
      switch (outcome.code) {
        case "validation_error": {
          return {
            message: `Validation error: ${(outcome.details ?? []).join(", ")}`,
            code: "INVALID_INPUT",
          };
        }
        case "organization_not_found": {
          return { message: orgNotFoundMessage(), code: "NETWORK_ERROR" };
        }
        case "rule_not_found": {
          // The caller supplied this id, so "no such rule" is a state they can
          // act on: re-check it. It is a rule's directory name, never the
          // request id `rule create` prints.
          return {
            message:
              `Rule ${ruleId ?? ""} was not found for this repository. ` +
              `\`ruleId\` is the rule's directory name under \`.taskless/rules/<engine>/\`.`,
            code: "RULE_NOT_FOUND",
          };
        }
        case "enqueue_failed": {
          return {
            message:
              "The request was recorded but could not be queued. Try again.",
            code: "NETWORK_ERROR",
          };
        }
        default: {
          return {
            message: `Request submission failed (${outcome.code}).`,
            code: "NETWORK_ERROR",
          };
        }
      }
    }
  }
}

/**
 * The request id `--resume` names, or `undefined` when the flag is absent.
 *
 * A resumed request was already submitted, so there is nothing for `--from` to
 * describe: passing both is a mistake about which request is meant, and is
 * refused rather than guessed at.
 */
function resumeRequestId(
  args: { resume?: string; from?: string },
  subcommand: "create" | "improve",
  fail: (message: string, code?: CLIErrorCode) => never
): string | undefined {
  if (args.resume === undefined) return undefined;
  if (args.from !== undefined) {
    fail(
      `--resume picks up a request that was already submitted, so it takes no --from file.\n  Example: ${getCliPrefix()} rule ${subcommand} --resume=<requestId>`,
      "INVALID_INPUT"
    );
  }
  const requestId = args.resume.trim();
  if (!isRequestId(requestId)) {
    fail(
      `--resume takes the request id a previous \`rule ${subcommand}\` printed, a UUID. Got "${args.resume}".`,
      "INVALID_INPUT"
    );
  }
  return requestId;
}

/**
 * Refuse a scaffold that is behind (or ahead of) this CLI, through the
 * command's own `fail`, before anything is sent to the service.
 *
 * The commands that write a served rule (`create`, `improve`, `restore`,
 * `rollback`) used to migrate a behind scaffold on the way to writing it:
 * the write path settles the layout first. That made them the last commands
 * besides `init` to move and delete tracked files as a side effect, after the
 * service call, with the migration prose on stderr even under `--json`.
 *
 * Policy `refuse`, not `scaffold-if-absent`: an absent scaffold is still
 * created by the write itself, only once there is a rule to write, as before.
 */
async function schemaOrFail(
  cwd: string,
  fail: (message: string, code?: CLIErrorCode) => never
): Promise<void> {
  try {
    await ensureSchema(cwd, "refuse");
  } catch (error) {
    if (error instanceof CLIError) fail(error.message, error.code);
    throw error;
  }
}

/**
 * Resolve identity (orgId from JWT, repositoryUrl from git remote), or fail.
 * `resolveIdentity` throws a CLIError carrying its own code. Read the field;
 * never re-derive the code from the message.
 */
async function identityOrFail(
  cwd: string,
  fail: (message: string, code?: CLIErrorCode) => never
): Promise<Identity> {
  try {
    return await resolveIdentity(cwd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(message, identityFailureCode(error));
  }
}

/**
 * Why a finished request delivered nothing to this CLI, for an end state
 * other than `generated`, `failed` and `unsupported`.
 *
 * `pr`, `merged` and `closed` are the pull-request delivery path: the rules
 * went to a pull request, never to a CLI. A request this CLI submits does not
 * take that path, but `--resume` polls any request id, so an older one can be
 * found there. `awaitRequest` keeps polling any status it does not know and
 * fails on a missing one, so the last two branches are a guard: if either
 * ever arrives, it is reported as a failure rather than as success.
 */
function undeliverableMessage(requestId: string, state: unknown): string {
  const nothingWritten = "No rules were written.";
  if (state === "pr" || state === "merged" || state === "closed") {
    return `Request ${requestId} is in state "${state}": its rules are delivered through a pull request, not to this CLI. ${nothingWritten}`;
  }
  if (typeof state !== "string" || state === "") {
    return `Request ${requestId} finished without a status this CLI can read. ${nothingWritten}`;
  }
  return `Request ${requestId} is in state "${stripControlCharacters(state)}", which this CLI does not recognize. ${nothingWritten}`;
}

/** How {@link completeRequest} reports, per command. */
interface CompletionOptions {
  /** Which command this is, for the `--resume` line a give-up names. */
  subcommand: "create" | "improve";
  json: boolean;
  fail: (message: string, code?: CLIErrorCode) => never;
  /** "Generated" or "Updated", for human output. */
  verb: string;
  /** The prefix for a request that ended `failed`. */
  failedPrefix: string;
  /** The command's `--json` success envelope for what was written. */
  output: (
    result: Omit<Delivered, "notices"> & { notices?: string[] }
  ) => unknown;
}

/**
 * Poll a submitted request to its end and deliver what it produced. Shared by
 * `create` and `improve`, whose only differences are wording and the envelope.
 * Returns how many rules were written.
 */
async function completeRequest(
  cwd: string,
  identity: Identity,
  requestId: string,
  options: CompletionOptions
): Promise<number> {
  const context = {
    token: identity.token,
    repositoryUrl: identity.repositoryUrl,
    orgId: identity.orgSubject,
    onProgress: (message: string) => console.error(message),
    resumeCommand: `${getCliPrefix()} rule ${options.subcommand} --resume=${requestId}`,
  };

  let delivered: Delivered;
  try {
    const status = await awaitRequest(context, requestId);
    switch (status.status) {
      case "unsupported": {
        options.fail(
          unsupportedMessage(requestErrorText(status)),
          "RULE_UNSUPPORTED"
        );
        break;
      }
      case "failed": {
        options.fail(
          `${options.failedPrefix}: ${requestErrorText(status) ?? "no reason was given"}`,
          "RULE_GENERATION_FAILED"
        );
        break;
      }
      case "generated": {
        break;
      }
      default: {
        // Only `generated` delivers. Any other end state wrote nothing, and
        // printing the success envelope with `rules: []` made it look like a
        // request that succeeded and produced no rules (#648).
        options.fail(
          undeliverableMessage(requestId, status.status),
          "RULE_GENERATION_FAILED"
        );
      }
    }
    delivered = await deliverRevisions(
      cwd,
      context,
      requestId,
      status.revisions
    );
  } catch (error) {
    if (error instanceof CLIError && error.reported) throw error;
    options.fail(
      error instanceof Error ? error.message : String(error),
      error instanceof CLIError && error.code ? error.code : "INTERNAL_ERROR"
    );
  }

  if (options.json) {
    console.log(
      JSON.stringify(
        options.output({
          rules: delivered.rules,
          files: delivered.files,
          ...(delivered.notices.length > 0
            ? { notices: delivered.notices }
            : {}),
        })
      )
    );
  } else {
    for (const notice of delivered.notices) console.error(`Warning: ${notice}`);
    console.log(`${options.verb} ${String(delivered.rules.length)} rule(s):\n`);
    for (const filePath of delivered.files) console.log(`  ${filePath}`);
  }
  return delivered.rules.length;
}

const createCommand = defineCommand({
  meta: {
    name: "create",
    description:
      "Create a new rule from a JSON file (use --from to specify the input file)",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    json: {
      type: "boolean",
      description: "Output as JSON",
      default: false,
    },
    from: {
      type: "string",
      description:
        "Path to a JSON file containing the rule request (required unless --resume). Example: --from=.taskless/.tmp-rule-request.json",
    },
    resume: {
      type: "string",
      description:
        "Keep waiting on a request a previous run submitted, by the request id it printed, instead of submitting a new one",
    },
    ...localModeFlags(
      "Direct the agent to use the local-only recipe (no API call)"
    ),
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);

    /** Emit an error and exit, respecting --json mode */
    function fail(
      message: string,
      code: CLIErrorCode = "INTERNAL_ERROR"
    ): never {
      if (args.json) {
        writeJsonError(code, message);
      } else {
        console.error(`Error: ${message}`);
      }
      process.exitCode = 1;
      throw new CLIError(message, code, { reported: true });
    }

    if (isLocalMode(args)) {
      // Anonymous rule creation runs in the agent, not the CLI. Point the
      // agent at the local-only recipe and exit cleanly. That recipe is
      // `create-sg-rule`: authoring an ast-grep rule on-device with no service
      // call is exactly what anonymous mode asks for, so it is the destination
      // rather than a `--local` variant of the service recipe.
      const message = `Local-mode rule generation runs in the agent. Run \`${getCliPrefix()} agent create-sg-rule\` to fetch the local-only recipe.`;
      if (args.json) {
        writeJsonError("INVALID_INPUT", message);
      } else {
        console.error(message);
      }
      process.exitCode = 1;
      return;
    }

    // Set to the number of rules written when generation succeeds; drives the
    // cli_rule_created event in the finally.
    let createdRuleCount: number | undefined;
    /** Poll, then fetch, verify, and write each produced rule. */
    async function complete(
      identity: Identity,
      requestId: string
    ): Promise<void> {
      const written = await completeRequest(cwd, identity, requestId, {
        subcommand: "create",
        json: args.json,
        fail,
        verb: "Generated",
        failedPrefix: "Rule generation failed",
        output: (result) =>
          createOutputSchema.parse({ success: true, requestId, ...result }),
      });
      if (written > 0) createdRuleCount = written;
    }

    try {
      const resumed = resumeRequestId(args, "create", fail);
      await schemaOrFail(cwd, fail);
      if (resumed !== undefined) {
        const identity = await identityOrFail(cwd, fail);
        console.error(`Resuming request ${resumed}. Waiting for generation...`);
        await complete(identity, resumed);
        return;
      }

      // 1. Read and validate --from file
      if (!args.from) {
        fail(
          `--from is required. Provide a path to a JSON file.\n  Example: ${getCliPrefix()} rule create --from=request.json`,
          "INVALID_INPUT"
        );
      }

      let request: ReturnType<typeof createInputSchema.parse>;
      try {
        request = await readJsonInput(
          resolve(cwd, args.from),
          createInputSchema
        );
      } catch (error) {
        fail(
          error instanceof Error ? error.message : String(error),
          "INVALID_INPUT"
        );
      }

      // 2. Resolve identity
      const identity = await identityOrFail(cwd, fail);

      // 3. Submit the request
      const submitted = await submitRequest(identity.token, {
        orgId: identity.orgSubject,
        repositoryUrl: identity.repositoryUrl,
        prompt: request.prompt,
        successCases: request.successCases,
        failureCases: request.failureCases,
      });
      if (submitted.status !== "ok") {
        const failure = describeSubmitFailure(submitted);
        fail(failure.message, failure.code);
      }
      const requestId = submitted.data.requestId;

      // 4. Poll, then fetch, verify, and write each produced rule
      console.error(`Rule requested (${requestId}). Waiting for generation...`);
      await complete(identity, requestId);
    } finally {
      // Concrete state event: a rule was actually generated and written.
      if (createdRuleCount !== undefined) {
        telemetry.capture("cli_rule_created", { ruleCount: createdRuleCount });
      }
    }
  },
});

const improveCommand = defineCommand({
  meta: {
    name: "improve",
    description:
      "Improve an existing rule with guidance (use --from to specify the input file)",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    json: {
      type: "boolean",
      description: "Output as JSON",
      default: false,
    },
    from: {
      type: "string",
      description:
        "Path to a JSON file containing { ruleId, guidance, references? } (required unless --resume). Example: --from=.taskless/.tmp-iterate-request.json",
    },
    resume: {
      type: "string",
      description:
        "Keep waiting on a request a previous run submitted, by the request id it printed, instead of submitting a new one",
    },
    ...localModeFlags(
      "Direct the agent to use the local-only recipe (no API call)"
    ),
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);

    /** Emit an error and exit, respecting --json mode */
    function fail(
      message: string,
      code: CLIErrorCode = "INTERNAL_ERROR"
    ): never {
      if (args.json) {
        writeJsonError(code, message);
      } else {
        console.error(`Error: ${message}`);
      }
      process.exitCode = 1;
      throw new CLIError(message, code, { reported: true });
    }

    if (isLocalMode(args)) {
      const message = `Local-mode rule improvement runs in the agent. Run \`${getCliPrefix()} agent improve-rule --local\` to fetch the local-only recipe.`;
      if (args.json) {
        writeJsonError("INVALID_INPUT", message);
      } else {
        console.error(message);
      }
      process.exitCode = 1;
      return;
    }

    // Set to the number of rules written when iteration succeeds; drives the
    // cli_rule_improved event in the finally.
    let improvedRuleCount: number | undefined;

    /** Poll, then fetch, verify, and write the new revision. */
    async function complete(
      identity: Identity,
      requestId: string
    ): Promise<void> {
      const written = await completeRequest(cwd, identity, requestId, {
        subcommand: "improve",
        json: args.json,
        fail,
        verb: "Updated",
        failedPrefix: "Rule iteration failed",
        output: (result) =>
          improveOutputSchema.parse({ success: true, requestId, ...result }),
      });
      if (written > 0) improvedRuleCount = written;
    }

    try {
      const resumed = resumeRequestId(args, "improve", fail);
      await schemaOrFail(cwd, fail);
      if (resumed !== undefined) {
        const identity = await identityOrFail(cwd, fail);
        console.error(`Resuming request ${resumed}. Waiting for generation...`);
        await complete(identity, resumed);
        return;
      }

      // 1. Read and validate --from file
      if (!args.from) {
        fail(
          `--from is required. Provide a path to a JSON file.\n  Example: ${getCliPrefix()} rule improve --from=request.json`,
          "INVALID_INPUT"
        );
      }

      let request: ReturnType<typeof improveInputSchema.parse>;
      try {
        request = await readJsonInput(
          resolve(cwd, args.from),
          improveInputSchema
        );
      } catch (error) {
        fail(
          error instanceof Error ? error.message : String(error),
          "INVALID_INPUT"
        );
      }

      // 2. Resolve identity
      const identity = await identityOrFail(cwd, fail);

      // 3. Submit the iterate request, addressed by the rule's own id
      const submitted = await iterateRule(identity.token, request.ruleId, {
        orgId: identity.orgSubject,
        repositoryUrl: identity.repositoryUrl,
        guidance: request.guidance,
        ...(request.references === undefined
          ? {}
          : { references: request.references }),
      });
      if (submitted.status !== "ok") {
        const failure = describeSubmitFailure(submitted, request.ruleId);
        fail(failure.message, failure.code);
      }
      const requestId = submitted.data.requestId;

      // 4. Poll, then fetch, verify, and write the new revision
      console.error(
        `Iterate request submitted (${requestId}). Waiting for generation...`
      );
      await complete(identity, requestId);
    } finally {
      // Concrete state event: a rule was actually iterated and rewritten.
      if (improvedRuleCount !== undefined) {
        telemetry.capture("cli_rule_improved", {
          ruleCount: improvedRuleCount,
        });
      }
    }
  },
});

const metaCommand = defineCommand({
  meta: {
    name: "meta",
    description:
      "Show sidecar metadata for a rule (no sidecar is written by this version)",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    json: {
      type: "boolean",
      description: "Output as JSON",
      default: false,
    },
    ...localModeFlags("Accepted for compatibility; meta is purely local"),
    id: {
      type: "positional",
      description: "Rule ID to look up",
      required: true,
    },
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());

    function fail(
      message: string,
      code: CLIErrorCode = "INTERNAL_ERROR"
    ): never {
      if (args.json) {
        writeJsonError(code, message);
      } else {
        console.error(`Error: ${message}`);
      }
      process.exitCode = 1;
      throw new CLIError(message, code, { reported: true });
    }

    // The sidecar is still READ, so a file that exists is reported. What
    // changed is what its absence means. It is not "this rule has no
    // metadata": no rule does. The sidecar is written from the `meta` block of
    // a rule status response, the service does not populate that block, and so
    // this CLI has never written one. Reporting RULE_NOT_FOUND sent agents
    // looking for a rule that was on disk the whole time.
    const meta = await readRuleMetaFile(cwd, args.id);
    if (!meta) {
      fail(
        `No metadata sidecar exists for rule "${args.id}", and this version of the CLI never writes one: ` +
          `the rule service does not return the metadata block that ` +
          `.taskless/rule-metadata/ is written from. This is not specific to "${args.id}". ` +
          `To iterate on a rule, pass its id (the rule's directory name under .taskless/rules/<engine>/) ` +
          `to \`${getCliPrefix()} rule improve --from=<file>\`, or use the local-only improve flow.`,
        "RULE_META_UNAVAILABLE"
      );
    }

    if (args.json) {
      let output;
      try {
        output = metaOutputSchema.parse({ id: args.id, ...meta });
      } catch (error) {
        if (error instanceof ZodError) {
          fail(
            `Invalid metadata for rule "${args.id}": ${formatZodIssues(error)}`,
            "INVALID_INPUT"
          );
        }
        fail(error instanceof Error ? error.message : String(error));
      }
      console.log(JSON.stringify(output));
    } else {
      console.log(`Metadata for rule "${args.id}":\n`);
      for (const [key, value] of Object.entries(meta)) {
        console.log(`  ${key}: ${String(value)}`);
      }
    }
  },
});

const deleteCommand = defineCommand({
  meta: {
    name: "delete",
    description: "Delete a rule and its test files",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    ...localModeFlags("Accepted for compatibility; delete is purely local"),
    json: {
      type: "boolean",
      description:
        "On error, write the standardized { ok:false, code, message } envelope to stdout instead of human text on stderr",
      default: false,
    },
    id: {
      type: "positional",
      description: "Rule ID to delete",
      required: true,
    },
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);
    const id = args.id;

    let success = false;
    try {
      const result = await deleteRuleFiles(cwd, id);
      if (result.outcome === "deleted") {
        // Silent on stdout under `--json`, deliberately, not an oversight.
        // The spec's `{ ok:false, code, message }` envelope is documented as
        // an ERROR envelope ("... exits with an error" — see
        // openspec/specs/cli-check/spec.md and cli-auth/spec.md), not a
        // general success/failure wrapper: `create`/`improve`/`meta` print on
        // success because they have a payload to hand back (generated rules,
        // metadata), and `delete` does not. `auth logout` is the same shape
        // for the same reason. Introduced this way in 07c0d3c; see
        // test/error-envelope.test.ts's "is silent on stdout when a real rule
        // is deleted in --json mode".
        if (!args.json) {
          console.log(`Deleted rule "${id}" and associated test files.`);
        }
        success = true;
      } else if (result.outcome === "ambiguous") {
        // Nothing was deleted, deliberately. Two engines hold this id, so
        // there is no single rule the caller can have meant, and picking one
        // deleted a rule they may not have wanted while reporting success.
        // Naming both paths is the whole remedy: `validate` and `verify` already
        // take a path, so the caller has somewhere to go.
        const message =
          `Rule "${id}" is held by ${result.engines.length} engines, ` +
          `so there is no single rule to delete: ${result.paths.join(", ")}. ` +
          `Remove the one you mean by path.`;
        if (args.json) {
          writeJsonError("RULE_ID_AMBIGUOUS", message);
        } else {
          console.error(`Error: ${message}`);
        }
        process.exitCode = 1;
      } else {
        // Engine-agnostic: `delete` takes a bare id and the rule could be
        // filed under any engine, so naming one in the failure would be a
        // guess — and was wrong for every rule that was not ast-grep.
        const message = `Rule "${id}" not found under .taskless/${RULES_DIRECTORY}/`;
        if (args.json) {
          writeJsonError("RULE_NOT_FOUND", message);
        } else {
          console.error(`Error: ${message}`);
        }
        process.exitCode = 1;
      }
    } finally {
      // Concrete state event: a rule and its tests were actually removed.
      if (success) {
        telemetry.capture("cli_rule_deleted");
      }
    }
  },
});

/**
 * Resolve identity and run `act` for a command that addresses an issued rule
 * by id, reporting any failure in both output modes. Every failure is a
 * `CLIError` carrying the code an agent branches on. Returns `undefined` once
 * a failure has been reported.
 */
async function runForIssuedRule<T>(
  args: { dir?: string; json: boolean },
  act: (cwd: string, identity: Identity) => Promise<T>,
  options: { writes?: boolean } = {}
): Promise<T | undefined> {
  const cwd = resolve(args.dir ?? process.cwd());
  const report = (message: string, code: CLIErrorCode): void => {
    if (args.json) writeJsonError(code, message);
    else console.error(`Error: ${message}`);
    process.exitCode = 1;
  };

  // A command that writes the rule refuses a scaffold it would otherwise
  // migrate on the way; see `schemaOrFail`. One that only reads the service
  // (`revisions`) has no reason to.
  if (options.writes) {
    try {
      await ensureSchema(cwd, "refuse");
    } catch (error) {
      if (!(error instanceof CLIError)) throw error;
      report(error.message, error.code ?? "INTERNAL_ERROR");
      return undefined;
    }
  }

  let identity: Identity;
  try {
    identity = await resolveIdentity(cwd);
  } catch (error) {
    report(
      error instanceof Error ? error.message : String(error),
      identityFailureCode(error)
    );
    return undefined;
  }

  try {
    return await act(cwd, identity);
  } catch (error) {
    report(
      error instanceof Error ? error.message : String(error),
      error instanceof CLIError && error.code ? error.code : "INTERNAL_ERROR"
    );
    return undefined;
  }
}

/**
 * The shared body of `rule restore` and `rule rollback`: run the recovery and
 * report it in both output modes.
 */
async function runRecovery(
  args: { dir?: string; json: boolean },
  ruleId: string,
  recover: (cwd: string, identity: Identity) => Promise<Recovered | string>
): Promise<void> {
  const outcome = await runForIssuedRule(args, recover, { writes: true });
  if (outcome === undefined) return;

  // A string is "nothing to do": the rule is already intact.
  if (typeof outcome === "string") {
    if (args.json) {
      console.log(
        JSON.stringify(
          recoverOutputSchema.parse({
            success: true,
            ruleId,
            files: [],
            notices: [outcome],
          })
        )
      );
    } else {
      console.log(outcome);
    }
    return;
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        recoverOutputSchema.parse({
          success: true,
          ruleId: outcome.ruleId,
          revisionId: outcome.revisionId,
          files: outcome.files,
          ...(outcome.notices.length > 0 ? { notices: outcome.notices } : {}),
        })
      )
    );
  } else {
    for (const notice of outcome.notices) console.log(notice);
  }
}

const restoreCommand = defineCommand({
  meta: {
    name: "restore",
    description:
      "Put back the version of a rule Taskless issued, after it was edited or deleted",
  },
  args: {
    dir: { type: "string", description: "Working directory" },
    json: { type: "boolean", description: "Output as JSON", default: false },
    id: {
      type: "positional",
      description:
        "Rule id: its directory name under .taskless/rules/<engine>/",
      required: true,
    },
  },
  async run({ args }) {
    await runRecovery(args, args.id, async (cwd, identity) => {
      const start = await beginRestore(cwd, identity, args.id);
      if (start.kind === "intact") return start.message;
      return restore(cwd, identity, args.id, start.expect);
    });
  },
});

const rollbackCommand = defineCommand({
  meta: {
    name: "rollback",
    description:
      "Make an earlier revision of a rule current, and write it to disk",
  },
  args: {
    dir: { type: "string", description: "Working directory" },
    json: { type: "boolean", description: "Output as JSON", default: false },
    id: {
      type: "positional",
      description:
        "Rule id: its directory name under .taskless/rules/<engine>/",
      required: true,
    },
    revision: {
      type: "positional",
      description: "The revision id to make current",
      required: true,
    },
  },
  async run({ args }) {
    await runRecovery(args, args.id, (cwd, identity) =>
      rollback(cwd, identity, args.id, args.revision)
    );
  },
});

const revisionsCommand = defineCommand({
  meta: {
    name: "revisions",
    description:
      "List a rule's recent revisions, to choose one for `rule rollback`",
  },
  args: {
    dir: { type: "string", description: "Working directory" },
    json: { type: "boolean", description: "Output as JSON", default: false },
    id: {
      type: "positional",
      description:
        "Rule id: its directory name under .taskless/rules/<engine>/",
      required: true,
    },
  },
  async run({ args }) {
    const result = await runForIssuedRule(args, async (_cwd, identity) => ({
      list: await revisions(identity, args.id),
      restoreRules: identity.restoreRules,
    }));
    if (result === undefined) return;
    const { list, restoreRules } = result;
    if (args.json) {
      console.log(
        JSON.stringify(revisionsOutputSchema.parse({ success: true, ...list }))
      );
    } else {
      for (const line of describeRevisions(list, restoreRules)) {
        console.log(line);
      }
    }
  },
});

const listCommand = defineCommand({
  meta: {
    name: "list",
    description: "List the rules in this project",
  },
  args: {
    dir: { type: "string", description: "Working directory" },
    json: { type: "boolean", description: "Output as JSON", default: false },
    ...localModeFlags("Accepted for compatibility; list is purely local"),
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());

    // An older scaffold keeps rules where this CLI does not look, so listing
    // one would answer "no rules" for a project that has some.
    try {
      await ensureSchema(cwd, "refuse");
    } catch (error) {
      if (!(error instanceof CLIError)) throw error;
      if (args.json) {
        writeJsonError(error.code ?? "INTERNAL_ERROR", error.message);
      } else {
        console.error(`Error: ${error.message}`);
      }
      process.exitCode = 1;
      throw new CLIError(error.message, error.code, { reported: true });
    }

    const rules = [];
    for (const engine of ENGINES) {
      for (const ruleId of await listRuleIds(cwd, engine)) {
        rules.push({
          ruleId,
          engine,
          path: `${TASKLESS_DIRECTORY}/${RULES_DIRECTORY}/${engine}/${ruleId}`,
        });
      }
    }

    if (args.json) {
      console.log(
        JSON.stringify(listOutputSchema.parse({ success: true, rules }))
      );
      return;
    }
    if (rules.length === 0) {
      console.log(
        `No rules found under ${TASKLESS_DIRECTORY}/${RULES_DIRECTORY}/.`
      );
      return;
    }
    const idWidth = Math.max(...rules.map((rule) => rule.ruleId.length));
    const engineWidth = Math.max(...ENGINES.map((engine) => engine.length));
    for (const { ruleId, engine, path } of rules) {
      console.log(
        `${ruleId.padEnd(idWidth)}  ${engine.padEnd(engineWidth)}  ${path}`
      );
    }
  },
});

export const ruleCommand = defineCommand({
  meta: {
    name: "rule",
    description:
      "List, create, improve, delete, restore or roll back Taskless rules",
  },
  subCommands: {
    list: listCommand,
    create: createCommand,
    improve: improveCommand,
    meta: metaCommand,
    delete: deleteCommand,
    restore: restoreCommand,
    rollback: rollbackCommand,
    revisions: revisionsCommand,
  },
});
