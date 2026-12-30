import {
  plainText,
  truncateText,
  type ReleaseChanges,
} from "../src/install/release-changes";

/**
 * Build one release's entry in the `tasklessChanges` digest from the CLI's
 * CHANGELOG. Pure; `write-release-digest.ts` is the script `pnpm bump` runs.
 */

/** How many releases the published digest covers. */
export const DIGEST_RELEASES = 20;

/** How many changes that are not breaking each release names. */
const HEADLINES = 3;
const HEADLINE_LENGTH = 160;

/** `**Breaking:** text`, or `**Breaking: text.** more`, opening a paragraph. */
const BREAKING = /^\*\*breaking:(?:\*\*)?\s*/i;

/** Bold text about a breaking change that the marker above does not match. */
const NEAR_MISS = /^\*\*[^*]*\bbreaking\b/i;

/** Markdown emphasis and links reduced to their text. */
function unmark(text: string): string {
  return plainText(
    text.replaceAll("**", "").replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
  );
}

function firstSentence(text: string): string {
  return /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
}

/** The entries under `## <version>`, each as its paragraphs. */
function releaseEntries(changelog: string, version: string): string[][] {
  const lines = changelog.split("\n");
  const start = lines.indexOf(`## ${version}`);
  if (start === -1) {
    throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  }
  const entries: string[][] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (line.startsWith("### ")) continue;
    if (line.startsWith("- ")) {
      entries.push([line.slice(2).replace(/^[0-9a-f]{7,40}: /, "")]);
    } else {
      entries.at(-1)?.push(line.replace(/^ {2}/, ""));
    }
  }
  return entries.map((entry) =>
    entry
      .join("\n")
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter((paragraph) => paragraph !== "")
  );
}

export function releaseDigest(
  changelog: string,
  version: string
): { release: ReleaseChanges; nearMisses: string[] } {
  const breaking: string[] = [];
  const headlines: string[] = [];
  const nearMisses: string[] = [];
  for (const paragraphs of releaseEntries(changelog, version)) {
    for (const paragraph of paragraphs) {
      if (BREAKING.test(paragraph)) {
        breaking.push(unmark(paragraph.replace(BREAKING, "")));
      } else if (NEAR_MISS.test(paragraph)) {
        nearMisses.push(unmark(paragraph));
      }
    }
    const [first] = paragraphs;
    if (first !== undefined && !BREAKING.test(first)) {
      headlines.push(
        truncateText(firstSentence(unmark(first)), HEADLINE_LENGTH)
      );
    }
  }
  return {
    release: {
      version,
      breaking,
      changes: headlines.slice(0, HEADLINES),
      more: Math.max(0, headlines.length - HEADLINES),
    },
    nearMisses,
  };
}

/**
 * The digest with `release` in front. A version already there is left as it
 * is, so a re-run changes nothing.
 */
export function withRelease(
  digest: ReleaseChanges[],
  release: ReleaseChanges
): ReleaseChanges[] {
  if (digest.some(({ version }) => version === release.version)) return digest;
  return [release, ...digest].slice(0, DIGEST_RELEASES);
}
