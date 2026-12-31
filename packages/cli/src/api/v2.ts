import createClient from "openapi-fetch";
import { z } from "zod";

import type { paths } from "../generated/api-v2";
import { getApiBaseUrl } from "./config";
import { parseRefusal, stripControlCharacters, type Refusal } from "./refusal";
import { buildLauncherPackage, LAUNCHER_PACKAGES } from "../install/launcher";
import { resolveRunEnvironment } from "../util/adoption-dimensions";
import type { CheckSummary } from "../schemas/check";
import type { SuppressedSummary } from "../rules/summarize-findings";
import { isRecord } from "../util/is-record";
import { CLI_VERSION, CLI_VERSION_HEADER } from "../version";

/**
 * The Taskless v2 rule API (taskless/taskless#229), typed from the vendored
 * `api-v2.schema.json`.
 *
 * Every call returns a {@link V2Outcome} and none throws for a condition the
 * service documents. That is the contract the v1 reconcile and restore clients
 * kept by staying on raw `fetch`; here it is kept by mapping the typed error
 * union to values in one place, so a caller branches on a code instead of
 * parsing a message. The version header is set on the client, so no call can
 * forget it: the service's version floor reads it, and so does the generator
 * when it decides whether to produce runtime rules for this client.
 */

type Method = "get" | "post";

type Operation<P extends keyof paths, M extends Method> = NonNullable<
  paths[P][M]
>;

type Responses<P extends keyof paths, M extends Method> =
  Operation<P, M> extends { responses: infer R } ? R : never;

type JsonOf<R> = R extends { content: { "application/json": infer B } }
  ? B
  : never;

/** The `200` body an operation documents. */
export type OkBody<P extends keyof paths, M extends Method> = JsonOf<
  Responses<P, M>[200 & keyof Responses<P, M>]
>;

type CodeOf<B> = B extends { error: infer E extends string } ? E : never;

/**
 * Every documented `error` code of an operation, except `unauthorized`, which
 * every operation shares and which gets an outcome of its own.
 */
export type ErrorCode<P extends keyof paths, M extends Method> = Exclude<
  CodeOf<JsonOf<Responses<P, M>[Exclude<keyof Responses<P, M>, 200>]>>,
  "unauthorized"
>;

/**
 * The result of a v2 call.
 *
 * - `ok`: the documented `200` body.
 * - `refused`: a recovery route answered `200` with a plan refusal. Only
 *   restore, rollback, and rule fetch can produce it.
 * - `error`: a documented error code. `details` is carried for
 *   `validation_error`, the one code the service explains.
 * - `unauthorized`: `401`. Its own outcome, because every caller answers it the
 *   same way (log in again) and it is never a verdict about the request.
 * - `upgrade_required`: the service answered `cli_upgrade_required`, on any
 *   route. It no longer serves this CLI version, so every caller answers it
 *   the same way (upgrade the CLI), and retrying can never help. It is
 *   recognized here, ahead of each route's own codes, so no route can let it
 *   fall through to `unavailable` and be reported as an outage.
 * - `unavailable`: anything the schema does not describe: a network failure, an
 *   undocumented status or code, or a body that is not what it says it is.
 *   `retryable` marks the ones a later attempt may not repeat (a network
 *   failure, `408`, `429`, or a `5xx`); a malformed body or an undocumented
 *   `4xx` will be answered the same way next time.
 */
export type V2Outcome<T, C extends string> =
  | { status: "ok"; data: T }
  | { status: "refused"; refusal: Refusal }
  | { status: "error"; code: C; httpStatus: number; details?: string[] }
  | { status: "unauthorized" }
  | { status: "upgrade_required"; httpStatus: number }
  | { status: "unavailable"; reason: string; retryable: boolean };

/** The error code the service answers a client below its version floor with. */
export const UPGRADE_REQUIRED_CODE = "cli_upgrade_required";

/**
 * What to tell the user when the service answered `upgrade_required`.
 *
 * The remedy names `@latest` rather than this build's pinned specifier: the
 * pinned one is the version the service just refused. `init` is what moves a
 * project to another CLI version, since `.taskless/taskless.json` records the
 * one it runs.
 */
export function upgradeRequiredMessage(): string {
  // A `self` build has no package; the release is the one to upgrade to.
  const packageName = buildLauncherPackage() ?? LAUNCHER_PACKAGES[0];
  return (
    `The Taskless service no longer supports this version of the CLI (${CLI_VERSION}). ` +
    `Upgrade it: run \`npx ${packageName}@latest init\` to move this project to the newest release, then run this command again.`
  );
}

/**
 * The sentence to append to a message about an `unavailable` outcome: advice
 * to try again when the failure is one a later attempt may not repeat, and
 * nothing otherwise. Retrying a malformed answer gets the same answer.
 */
export function retryAdvice(outcome: { retryable: boolean }): string {
  return outcome.retryable
    ? " This is usually temporary; try again in a few minutes."
    : "";
}

/**
 * A list of an operation's error codes, checked for completeness at compile
 * time. The types are erased at runtime, so the codes a call recognizes have to
 * exist as values; this keeps that list from quietly falling behind the schema
 * when a refresh adds a code. A missing code is a type error here, not an
 * `unavailable` at 2am.
 */
function errorCodes<C extends string>() {
  return <const A extends readonly C[]>(
    codes: A & ([C] extends [A[number]] ? unknown : "missing a documented code")
  ): readonly C[] => codes;
}

/** Create the v2 client. Exported for tests that assert on the wire. */
export function createV2Client(token: string) {
  // Schema paths include the /cli/ prefix, so the base URL is the origin.
  const baseUrl = getApiBaseUrl().replace(/\/cli\/?$/, "");
  return createClient<paths>({
    baseUrl,
    headers: {
      Authorization: `Bearer ${token}`,
      [CLI_VERSION_HEADER]: CLI_VERSION,
    },
  });
}

type Fetched = { data?: unknown; error?: unknown; response: Response };

/** Whether an undocumented status is one a later attempt may not repeat. */
function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/**
 * Describe a thrown fetch by its cause.
 *
 * Node's fetch throws `TypeError("fetch failed")` for every transport failure
 * and puts what actually happened (DNS, a refused connection, TLS) on `cause`.
 * The outer message says nothing a user can act on, so the cause replaces it
 * when there is one. A refused connection to a dual-stack host is an
 * `AggregateError` with an empty message, which leaves only its `code`.
 */
function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  if (cause instanceof Error && cause.message !== "") return cause.message;
  if (isRecord(cause) && typeof cause.code === "string") return cause.code;
  return error.message;
}

/**
 * Turn an `openapi-fetch` result into an outcome.
 *
 * The thrown cases are the transport's: a network failure, and a `200` whose
 * body is not JSON (openapi-fetch parses a success body and throws on garbage,
 * where it hands an error body back as text). Both are `unavailable`.
 */
async function settle<T, C extends string>(
  call: () => Promise<Fetched>,
  codes: readonly C[],
  accept: (data: unknown) => V2Outcome<T, C>
): Promise<V2Outcome<T, C>> {
  let fetched: Fetched;
  try {
    fetched = await call();
  } catch (error) {
    // A body that failed to parse is an answer, not a transport failure, and
    // the same server will most likely give it again.
    return error instanceof SyntaxError
      ? {
          status: "unavailable",
          reason: "invalid response body",
          retryable: false,
        }
      : {
          status: "unavailable",
          reason: `network error: ${describeNetworkError(error)}`,
          retryable: true,
        };
  }

  const { response } = fetched;
  if (response.status === 401) return { status: "unauthorized" };
  if (response.ok) return accept(fetched.data);

  // `details` and an undocumented `code` are server text that ends up printed
  // to a terminal, so both lose their control characters here, once, rather
  // than at every message that interpolates them.
  const body = fetched.error;
  const code = isRecord(body) ? body.error : undefined;
  if (code === UPGRADE_REQUIRED_CODE) {
    return { status: "upgrade_required", httpStatus: response.status };
  }
  if (typeof code === "string" && (codes as readonly string[]).includes(code)) {
    const details =
      isRecord(body) && Array.isArray(body.details)
        ? body.details
            .filter((detail): detail is string => typeof detail === "string")
            .map((detail) => stripControlCharacters(detail))
        : undefined;
    return {
      status: "error",
      code: code as C,
      httpStatus: response.status,
      ...(details === undefined ? {} : { details }),
    };
  }
  return {
    status: "unavailable",
    reason:
      typeof code === "string"
        ? `HTTP ${String(response.status)} (${stripControlCharacters(code)})`
        : `HTTP ${String(response.status)}`,
    retryable: isTransientStatus(response.status),
  };
}

/** Accept any object body as the documented shape. */
function acceptObject<T, C extends string>(data: unknown): V2Outcome<T, C> {
  if (!isRecord(data)) {
    return {
      status: "unavailable",
      reason: "invalid response body",
      retryable: false,
    };
  }
  return { status: "ok", data: data as T };
}

// --- Served rules: fetch, restore, rollback ---

type RestoreOk = OkBody<"/cli/api/v2/rule/{ruleId}/restore", "post">;

/** A served rule: the `200` body of fetch, restore, or rollback, minus the refusal. */
export type ServedRule = Omit<
  Extract<RestoreOk, { restoreRules: true }>,
  "restoreRules"
>;

/** One engine's file set within a {@link ServedRule}. */
export type ServedFileSet = ServedRule["rules"][number];

/**
 * Split a recovery route's `200` into a served rule or a refusal.
 *
 * Restore and rollback mark both with `restoreRules`. A fetch marks only the
 * refusal, so the served shape is recognized by carrying `rules` instead. A
 * body that is neither is `unavailable`, never an empty success.
 */
function acceptServed<C extends string>(
  data: unknown
): V2Outcome<ServedRule, C> {
  const refusal = parseRefusal(data);
  if (refusal !== undefined) return { status: "refused", refusal };
  if (
    !isRecord(data) ||
    !Array.isArray(data.rules) ||
    typeof data.ruleId !== "string" ||
    typeof data.revisionId !== "string"
  ) {
    return {
      status: "unavailable",
      reason: "the response carried neither a rule nor a refusal",
      retryable: false,
    };
  }
  const { restoreRules: _marker, ...served } = data;
  return { status: "ok", data: served as unknown as ServedRule };
}

export type FetchRuleCode = ErrorCode<"/cli/api/v2/rule/{ruleId}", "get">;

const FETCH_RULE_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/rule/{ruleId}", "get">
>()([
  "validation_error",
  "organization_not_found",
  "rule_not_found",
  "revision_not_found",
  "rule_not_restorable",
]);

/**
 * Fetch a rule's file set: its head by default, or `revision`.
 *
 * Omit `revision` for a rule a request just produced. The head is served on
 * every plan, while naming a revision, even the head's own, is a recovery read
 * that a plan without `restoreRules` is refused.
 */
export function fetchRule(
  token: string,
  ruleId: string,
  query: { repositoryUrl: string; orgId?: string | number; revision?: string }
): Promise<V2Outcome<ServedRule, FetchRuleCode>> {
  const client = createV2Client(token);
  return settle<ServedRule, FetchRuleCode>(
    () =>
      client.GET("/cli/api/v2/rule/{ruleId}", {
        params: {
          path: { ruleId },
          query: {
            repositoryUrl: query.repositoryUrl,
            ...(query.orgId === undefined
              ? {}
              : { orgId: String(query.orgId) }),
            ...(query.revision === undefined
              ? {}
              : { revision: query.revision }),
          },
        },
      }),
    FETCH_RULE_CODES,
    acceptServed
  );
}

export type RestoreCode = ErrorCode<
  "/cli/api/v2/rule/{ruleId}/restore",
  "post"
>;

const RESTORE_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/rule/{ruleId}/restore", "post">
>()([
  "validation_error",
  "organization_not_found",
  "rule_not_found",
  "rule_not_restorable",
]);

/** Ask for a rule's current revision. Never called by `check`. */
export function restoreRule(
  token: string,
  ruleId: string,
  body: { repositoryUrl: string; orgId?: string | number }
): Promise<V2Outcome<ServedRule, RestoreCode>> {
  const client = createV2Client(token);
  return settle<ServedRule, RestoreCode>(
    () =>
      client.POST("/cli/api/v2/rule/{ruleId}/restore", {
        params: { path: { ruleId } },
        body,
      }),
    RESTORE_CODES,
    acceptServed
  );
}

export type RollbackCode = ErrorCode<
  "/cli/api/v2/rule/{ruleId}/rollback",
  "post"
>;

const ROLLBACK_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/rule/{ruleId}/rollback", "post">
>()([
  "validation_error",
  "organization_not_found",
  "rule_not_found",
  "revision_not_found",
  "rule_not_restorable",
]);

/** Make an earlier revision current and receive its files. */
export function rollbackRule(
  token: string,
  ruleId: string,
  body: { repositoryUrl: string; revisionId: string; orgId?: string | number }
): Promise<V2Outcome<ServedRule, RollbackCode>> {
  const client = createV2Client(token);
  return settle<ServedRule, RollbackCode>(
    () =>
      client.POST("/cli/api/v2/rule/{ruleId}/rollback", {
        params: { path: { ruleId } },
        body,
      }),
    ROLLBACK_CODES,
    acceptServed
  );
}

/** A rule's recent revisions: the `200` body of the revisions listing. */
export type RevisionList = OkBody<"/cli/api/v2/rule/{ruleId}/revisions", "get">;

export type RevisionsCode = ErrorCode<
  "/cli/api/v2/rule/{ruleId}/revisions",
  "get"
>;

const REVISIONS_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/rule/{ruleId}/revisions", "get">
>()(["validation_error", "organization_not_found", "rule_not_found"]);

/**
 * Accept a revisions listing only when it has the documented shape. Anything
 * else is `unavailable`, never an empty list: reading a malformed body as no
 * revisions would tell the user the rule has no history.
 */
function acceptRevisions<C extends string>(
  data: unknown
): V2Outcome<RevisionList, C> {
  if (
    !isRecord(data) ||
    typeof data.ruleId !== "string" ||
    !Array.isArray(data.revisions) ||
    typeof data.truncated !== "boolean"
  ) {
    return {
      status: "unavailable",
      reason: "the response was not a revision listing",
      retryable: false,
    };
  }
  return { status: "ok", data: data as unknown as RevisionList };
}

/**
 * List a rule's recent revisions, to choose one to roll back to. Carries no
 * rule bytes, so it is served on every plan and never refused.
 */
export function listRevisions(
  token: string,
  ruleId: string,
  query: { repositoryUrl: string; orgId?: string | number }
): Promise<V2Outcome<RevisionList, RevisionsCode>> {
  const client = createV2Client(token);
  return settle<RevisionList, RevisionsCode>(
    () =>
      client.GET("/cli/api/v2/rule/{ruleId}/revisions", {
        params: {
          path: { ruleId },
          query: {
            repositoryUrl: query.repositoryUrl,
            ...(query.orgId === undefined
              ? {}
              : { orgId: String(query.orgId) }),
          },
        },
      }),
    REVISIONS_CODES,
    acceptRevisions
  );
}

// --- Generation: request, poll, iterate ---

export type RequestBody = NonNullable<
  Operation<"/cli/api/v2/request", "post">["requestBody"]
>["content"]["application/json"];

export type RequestAccepted = OkBody<"/cli/api/v2/request", "post">;

/**
 * Whether `value` has the shape of a request id, which the service documents
 * as a UUID. `guid`, not `uuid`: the shape is what matters, not the RFC
 * version bits.
 *
 * A request id is printed inside a `--resume` command that an agent is told
 * to run, so one that is anything else is refused rather than passed on: it
 * would put server-authored text on a command line.
 */
export function isRequestId(value: unknown): value is string {
  return z.guid().safeParse(value).success;
}

/** Accept a submit or iterate body only when it names a well-formed request. */
function acceptRequest<C extends string>(
  data: unknown
): V2Outcome<RequestAccepted, C> {
  if (!isRecord(data) || !isRequestId(data.requestId)) {
    return {
      status: "unavailable",
      reason: "invalid response body",
      retryable: false,
    };
  }
  return { status: "ok", data: data as RequestAccepted };
}

export type RequestCode = ErrorCode<"/cli/api/v2/request", "post">;

const REQUEST_CODES = errorCodes<ErrorCode<"/cli/api/v2/request", "post">>()([
  "validation_error",
  "organization_not_found",
  "enqueue_failed",
]);

/** Create a generation request. */
export function submitRequest(
  token: string,
  body: RequestBody
): Promise<V2Outcome<RequestAccepted, RequestCode>> {
  const client = createV2Client(token);
  return settle<RequestAccepted, RequestCode>(
    () => client.POST("/cli/api/v2/request", { body }),
    REQUEST_CODES,
    acceptRequest
  );
}

export type RequestStatus = OkBody<"/cli/api/v2/request/{requestId}", "get">;

export type RequestStatusCode = ErrorCode<
  "/cli/api/v2/request/{requestId}",
  "get"
>;

const REQUEST_STATUS_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/request/{requestId}", "get">
>()(["validation_error", "organization_not_found", "request_not_found"]);

/** Poll a generation request. Returns rule ids and revisions, never content. */
export function getRequestStatus(
  token: string,
  requestId: string,
  query: { repositoryUrl: string; orgId?: string | number }
): Promise<V2Outcome<RequestStatus, RequestStatusCode>> {
  const client = createV2Client(token);
  return settle<RequestStatus, RequestStatusCode>(
    () =>
      client.GET("/cli/api/v2/request/{requestId}", {
        params: {
          path: { requestId },
          query: {
            repositoryUrl: query.repositoryUrl,
            ...(query.orgId === undefined
              ? {}
              : { orgId: String(query.orgId) }),
          },
        },
      }),
    REQUEST_STATUS_CODES,
    acceptObject
  );
}

export type IterateBody = NonNullable<
  Operation<"/cli/api/v2/rule/{ruleId}/iterate", "post">["requestBody"]
>["content"]["application/json"];

export type IterateCode = ErrorCode<
  "/cli/api/v2/rule/{ruleId}/iterate",
  "post"
>;

const ITERATE_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/rule/{ruleId}/iterate", "post">
>()([
  "validation_error",
  "organization_not_found",
  "rule_not_found",
  "enqueue_failed",
]);

/** Ask for a new revision of a rule. Creates a new request to poll. */
export function iterateRule(
  token: string,
  ruleId: string,
  body: IterateBody
): Promise<V2Outcome<RequestAccepted, IterateCode>> {
  const client = createV2Client(token);
  return settle<RequestAccepted, IterateCode>(
    () =>
      client.POST("/cli/api/v2/rule/{ruleId}/iterate", {
        params: { path: { ruleId } },
        body,
      }),
    ITERATE_CODES,
    acceptRequest
  );
}

// --- Reconcile and identity ---

export type ReconcileBody = NonNullable<
  Operation<"/cli/api/v2/reconcile", "post">["requestBody"]
>["content"]["application/json"];

/**
 * `environment` on the reconcile body, declared here until the vendored schema
 * is refreshed.
 *
 * The live `/cli/api/v2/__schema` already publishes it as optional
 * (`{ ci?: boolean; provider?: string }`, no other keys). Regenerating to pick
 * it up would also vendor error codes the service has added since
 * (`github_forbidden`, `github_unavailable`, `cli_upgrade_required`), which
 * every v2 client must then handle; that is its own change. Once the schema
 * is re-vendored this intersection is redundant and can be deleted.
 */
type ReconcileRequest = ReconcileBody & {
  environment?: { ci?: boolean; provider?: string };
};

export type ReconcileResult = OkBody<"/cli/api/v2/reconcile", "post">;

export type ReconcileCode = ErrorCode<"/cli/api/v2/reconcile", "post">;

const RECONCILE_CODES = errorCodes<
  ErrorCode<"/cli/api/v2/reconcile", "post">
>()(["validation_error", "organization_not_found"]);

/**
 * Report every rule the client holds and receive a verdict for each.
 *
 * The body is returned as the service sent it, checked only for being an
 * object. Turning it into dispositions, including the accounting that fails a
 * reported rule the response never mentions, belongs to the caller: a
 * shape-check here would be a second, weaker version of that accounting.
 */
export function reconcileRules(
  token: string,
  body: ReconcileBody
): Promise<V2Outcome<ReconcileResult, ReconcileCode>> {
  const client = createV2Client(token);
  // Attached here rather than by each caller, so no reconcile can be sent
  // without it. The service only records when a repository last reconciled
  // from CI; verdicts are identical with or without it.
  const request: ReconcileRequest = {
    ...body,
    environment: resolveRunEnvironment(),
  };
  return settle<ReconcileResult, ReconcileCode>(
    () => client.POST("/cli/api/v2/reconcile", { body: request }),
    RECONCILE_CODES,
    acceptObject
  );
}

export type WhoamiResult = OkBody<"/cli/api/v2/whoami", "get">;

/**
 * Identity and organizations for the token. `signal` bounds a caller that
 * cannot wait, such as the best-effort run report.
 */
export function whoami(
  token: string,
  options: { signal?: AbortSignal } = {}
): Promise<V2Outcome<WhoamiResult, never>> {
  const client = createV2Client(token);
  return settle<WhoamiResult, never>(
    () =>
      client.GET(
        "/cli/api/v2/whoami",
        options.signal === undefined ? {} : { signal: options.signal }
      ),
    [] as readonly never[],
    acceptObject
  );
}

// --- Run log ---

/**
 * The body of `POST /cli/api/v2/runs` (taskless/taskless#772): what one
 * authenticated `check` found, as counts.
 *
 * Declared here until the vendored schema is refreshed, as reconcile's
 * `environment` is, and for the same reason: the operation is published by
 * `/cli/api/v2/__schema`, and re-vendoring to pick it up is its own change.
 * Once it is vendored, derive this from `paths` and delete the declaration.
 */
export interface RunReportBody {
  orgId?: string | number;
  repositoryUrl: string;
  /** Made once per run and reused on a retry, so the service stores it once. */
  runId: string;
  cliVersion: string;
  environment: { ci: boolean; provider?: string };
  git?: { commit?: string; branch?: string };
  scope?: { diff?: boolean; rules?: boolean };
  exitCode: number;
  durationMs?: number;
  ruleCount: number;
  summary: CheckSummary;
  /** Findings a comment ignored, counted apart from `summary`. */
  suppressed?: SuppressedSummary;
}

export interface RunReportResult {
  runId: string;
  /** False when a run with this id was already stored. */
  recorded: boolean;
}

/**
 * Record one `check` run with the organization.
 *
 * Every non-`200` is an `unavailable` or `unauthorized` outcome rather than a
 * documented code: the only caller ignores all of them, since a run report can
 * never change what `check` printed or how it exited. Sent through `fetch`
 * rather than the typed client because the operation is not in the vendored
 * schema yet; the base URL and headers are the client's own.
 */
export function reportRun(
  token: string,
  body: RunReportBody,
  options: { signal?: AbortSignal } = {}
): Promise<V2Outcome<RunReportResult, never>> {
  const baseUrl = getApiBaseUrl().replace(/\/cli\/?$/, "");
  return settle<RunReportResult, never>(
    async () => {
      const response = await fetch(
        new Request(`${baseUrl}/cli/api/v2/runs`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            [CLI_VERSION_HEADER]: CLI_VERSION,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        })
      );
      const text = await response.text();
      if (response.ok) {
        // Thrown as openapi-fetch throws it, so `settle` reads garbage the same.
        return { data: JSON.parse(text) as unknown, response };
      }
      let error: unknown = text;
      try {
        error = JSON.parse(text) as unknown;
      } catch {
        // An error body that is not JSON is kept as text, as openapi-fetch does.
      }
      return { error, response };
    },
    [] as readonly never[],
    acceptObject
  );
}
