import { readFileSync, writeFileSync } from "node:fs";

import {
  CHANGES_FIELD,
  type ReleaseChanges,
} from "../src/install/release-changes";
import { packageFile } from "./artifacts";
import { releaseDigest, withRelease } from "./release-digest";

/**
 * Add the version being released to `tasklessChanges` in package.json, which
 * npm serves with the version manifest. Runs in `pnpm bump`, after
 * `changeset version`, so the entry is reviewed in the Version Packages PR. To
 * correct it, edit the changeset: the PR is rebuilt from `main` on every push.
 */
const path = packageFile("package.json");
const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<
  string,
  unknown
> & { version: string };
const digest = (manifest[CHANGES_FIELD] ?? []) as ReleaseChanges[];

const { release, nearMisses } = releaseDigest(
  readFileSync(packageFile("CHANGELOG.md"), "utf8"),
  manifest.version
);
const updated = withRelease(digest, release);
if (updated === digest) {
  console.log(`Release digest: ${manifest.version} is already there.`);
} else {
  manifest[CHANGES_FIELD] = updated;
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(
    `Release digest: added ${manifest.version} with ${String(release.breaking.length)} breaking change(s).`
  );
  for (const text of nearMisses) {
    console.warn(
      `Warning: not counted as breaking, since the paragraph does not start with "**Breaking:**": ${text}`
    );
  }
}
