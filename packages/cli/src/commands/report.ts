import { resolve } from "node:path";
import process from "node:process";

import { defineCommand } from "citty";

import { ensureSchema } from "../filesystem/directory";
import { assembleReport } from "../report/assemble";
import { buildDraft } from "../report/draft";
import { reportFactsSchema } from "../schemas/report-facts";
import {
  deletePublishedReport,
  encodeReport,
  publishReport,
} from "../report/publish";
import { readRecord, removeRecord, writeRecord } from "../report/records";
import { reportSchemaIssues } from "../report/schema";
import { renderPreview, renderSummary } from "../report/summary";
import type { ReportV1 } from "../report/types";
import { getTelemetry } from "../telemetry";
import { writeJsonError, type CLIErrorCode } from "../types/errors";
import { CLIError } from "../util/cli-error";
import { readJsonInput } from "../util/json-input";
import { getCliPrefix } from "../util/package-manager";

/** Per-tier rule counts: what telemetry may know about a report. */
function tierCounts(report: ReportV1): Record<string, number> {
  const counts = { cli: 0, legacy: 0, cloud: 0 };
  for (const rule of report.rules) counts[rule.tier] += 1;
  return counts;
}

export const reportCommand = defineCommand({
  meta: {
    name: "report",
    description:
      "Draft, preview, publish, or delete a Taskless report on tskl.es (an unlisted page showing what your rules catch)",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    from: {
      type: "string",
      description:
        "Publish: path to the facts JSON the agent wrote, e.g. .taskless/.tmp-report.json",
    },
    preview: {
      type: "boolean",
      description:
        "With --from: print the finished summary here and publish nothing",
      default: false,
    },
    delete: {
      type: "string",
      description:
        "Delete a published report by its record in .taskless/reports/, e.g. 2026-10-13_142200.json",
    },
    json: {
      type: "boolean",
      description:
        "Print JSON: the publish result, or the { ok:false, code, message } envelope on error",
      default: false,
    },
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);

    /** Report a failure once, in the requested form, and stop. */
    function fail(error: CLIError): never {
      const code: CLIErrorCode = error.code ?? "INTERNAL_ERROR";
      if (args.json) {
        writeJsonError(code, error.message, error.details);
      } else {
        // The code is printed so a recipe can branch on it without `--json`.
        console.error(`Error (${code}): ${error.message}`);
      }
      telemetry.capture("cli_report_refused", { code });
      process.exitCode = 1;
      throw new CLIError(error.message, code, { reported: true });
    }

    async function guarded<T>(work: () => Promise<T>): Promise<T> {
      try {
        return await work();
      } catch (error) {
        if (error instanceof CLIError) fail(error);
        throw error;
      }
    }

    if (args.from !== undefined && args.delete !== undefined) {
      fail(
        new CLIError(
          "--from publishes and --delete deletes; pass one or the other.",
          "INVALID_INPUT"
        )
      );
    }

    // Refused rather than ignored: a caller who typed --preview expects that
    // nothing leaves the machine and nothing is deleted.
    if (args.preview && args.from === undefined) {
      fail(
        new CLIError(
          "--preview shows the report that --from would publish; pass --from=<facts file> with it.",
          "INVALID_INPUT"
        )
      );
    }

    // REFUSES rather than migrates, in every mode. The draft only reads,
    // and `0005` moves and deletes tracked files, so drafting a report used to
    // rewrite the repository. `init` is the one command that migrates.
    // Still scaffolds a `.taskless/` that is absent: a fresh directory is not
    // a rewrite.
    await guarded(() =>
      ensureSchema(cwd, "scaffold-if-absent", {
        onNotice: (message: string) => {
          if (!args.json) console.error(message);
        },
      })
    );

    if (args.delete !== undefined) {
      const record = args.delete;
      await guarded(async () => {
        const { path, published } = await readRecord(cwd, record);
        // The record goes only once the service confirms: it holds the only
        // credential that can try again.
        await deletePublishedReport(published.deleteUrl);
        await removeRecord(path);
        telemetry.capture("cli_report_deleted");
        if (args.json) {
          console.log(JSON.stringify({ ok: true, deleted: published.url }));
        } else {
          // Per tskl.es, caches may serve the page for up to a day after.
          console.log(
            `Deleted the report at ${published.url}. Cached copies may be served for up to a day.`
          );
        }
      });
      return;
    }

    if (args.from === undefined) {
      const draft = await buildDraft(cwd);
      telemetry.capture("cli_report_drafted", {
        rules: draft.rules.length,
      });
      console.log(JSON.stringify(draft, null, 2));
      return;
    }

    const factsPath = resolve(cwd, args.from);
    await guarded(async () => {
      let facts;
      try {
        facts = await readJsonInput(factsPath, reportFactsSchema);
      } catch (error) {
        throw new CLIError(
          error instanceof Error ? error.message : String(error),
          "REPORT_INVALID"
        );
      }

      const now = new Date();
      const draft = await buildDraft(
        cwd,
        new Map(
          facts.rules.flatMap(({ id, examples }) =>
            examples === undefined ? [] : [[id, examples] as const]
          )
        )
      );
      const report = assembleReport(draft, facts, now);

      const issues = reportSchemaIssues(report);
      if (issues.length > 0) {
        throw new CLIError(
          `The assembled report does not match the tskl.es schema:\n  ${issues.join("\n  ")}`,
          "REPORT_INVALID"
        );
      }
      const body = encodeReport(report);

      // Every check a publish makes has passed by here, and nothing has been
      // sent, so a report that previews is one that can be published.
      if (args.preview) {
        telemetry.capture("cli_report_previewed", {
          ...tierCounts(report),
          withheldFixtures: report.redaction.withheldFixtures,
        });
        const summary = renderPreview(report, draft.unmeasured);
        console.log(
          args.json
            ? JSON.stringify({ ok: true, published: false, summary })
            : summary
        );
        return;
      }

      const published = await publishReport(body);
      const record = await writeRecord(cwd, published, now);
      telemetry.capture("cli_report_published", {
        ...tierCounts(report),
        withheldFixtures: report.redaction.withheldFixtures,
      });

      const summary = renderSummary({
        report,
        unmeasured: draft.unmeasured,
        url: published.url,
        expiresAt: published.expiresAt,
        record,
        invocation: getCliPrefix(),
      });
      if (args.json) {
        console.log(
          JSON.stringify({
            ok: true,
            url: published.url,
            expiresAt: published.expiresAt,
            record: `.taskless/reports/${record}`,
            summary,
          })
        );
      } else {
        console.log(summary);
      }
    });
  },
});
