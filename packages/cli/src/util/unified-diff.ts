/**
 * The files a unified diff changes, and the lines it adds to each.
 *
 * `check --diff` scopes a run to whole files and uses the file headers alone;
 * `--changes-only` also uses the added lines. Hunks have to be walked either
 * way, and not skipped by pattern: a hunk line that adds the text `++ b/x`
 * reads `+++ b/x`, exactly a header. The hunk header's line counts say where
 * each hunk ends, so the walk consumes a hunk's lines by count and only reads
 * headers between hunks.
 *
 * No git is run and no git configuration is consulted. Whatever produced the
 * diff (git, jj, Mercurial, a diff fetched from a forge) is the caller's
 * concern; this reads the text. Paths are taken with their first component
 * removed, as `patch -p1` does, so `a/`/`b/` and git's mnemonic `i/`/`w/`/`c/`
 * prefixes all resolve to the same path.
 */

/** A run of lines, one-based and inclusive at both ends. */
export interface LineRange {
  start: number;
  end: number;
}

export interface DiffFiles {
  /** New-side paths of every file added, modified, renamed or copied. In order, without duplicates. */
  paths: string[];
  /**
   * New-side lines the diff adds or modifies, for each of `paths`. Empty for a
   * file that gained no line: a pure rename, a mode change, a binary, or a
   * change that only removes lines.
   */
  addedLines: Map<string, LineRange[]>;
  /**
   * Whether a hunk is in the combined format git prints for a merge (`@@@`).
   * Its lines are not read, so `addedLines` is incomplete.
   */
  combined: boolean;
  /**
   * Whether the input held at least one file header. False on text that is
   * not a unified diff at all, which a caller must not read as "no files
   * changed": the two produce the same empty `paths`.
   */
  recognized: boolean;
}

const DEV_NULL = "/dev/null";
const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const COMBINED_HUNK_HEADER = /^@@@+ -\d/;

/** Escape sequences git writes inside a C-quoted path, other than octal bytes. */
const ESCAPES: Readonly<Record<string, number>> = {
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
  '"': 0x22,
  "\\": 0x5c,
};

/**
 * Read one C-quoted string starting at `text[0] === '"'`.
 *
 * git quotes a path holding a byte it considers unusual (non-ASCII under the
 * default `core.quotePath`, a quote, a backslash, a control character) and
 * writes non-ASCII as octal escapes of its UTF-8 bytes, so the bytes are
 * collected and decoded once at the end rather than per escape.
 */
function readQuoted(text: string): { value: string; rest: string } | undefined {
  const bytes: number[] = [];
  let index = 1;
  while (index < text.length) {
    const character = text[index]!;
    if (character === '"') {
      return {
        value: Buffer.from(bytes).toString("utf8"),
        rest: text.slice(index + 1),
      };
    }
    if (character === "\\") {
      const next = text[index + 1] ?? "";
      const octal = /^[0-7]{3}/.exec(text.slice(index + 1));
      if (octal !== null) {
        bytes.push(Number.parseInt(octal[0], 8));
        index += 4;
        continue;
      }
      const escaped = ESCAPES[next];
      if (escaped === undefined) return undefined;
      bytes.push(escaped);
      index += 2;
      continue;
    }
    bytes.push(...Buffer.from(character, "utf8"));
    index += 1;
  }
  return undefined;
}

/** A header path as written: unquoted, without a trailing timestamp. */
function headerPath(raw: string): string | undefined {
  if (raw.startsWith('"')) return readQuoted(raw)?.value;
  // A plain `diff -u` appends a tab and a timestamp; git never writes a tab
  // into an unquoted path, so everything after one is not the path.
  const tab = raw.indexOf("\t");
  return tab === -1 ? raw : raw.slice(0, tab);
}

/** `path` with its first component removed, as `patch -p1` does. */
function stripPrefix(path: string): string {
  const slash = path.indexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}

/**
 * The new-side path from `diff --git <old> <new>`, when it can be known from
 * that line alone.
 *
 * Quoted halves are unambiguous. Unquoted halves are separated by a space that
 * a path can also contain, so the line is split only where both halves name
 * the same path after their prefixes are removed, which is every change but a
 * rename or copy. Those carry `rename to`/`copy to` lines, read separately.
 */
function gitHeaderNewPath(rest: string): string | undefined {
  if (rest.startsWith('"')) {
    const old = readQuoted(rest);
    if (old === undefined) return undefined;
    const tail = old.rest.trimStart();
    const next = tail.startsWith('"') ? readQuoted(tail)?.value : tail;
    return next === undefined ? undefined : stripPrefix(next);
  }
  const lastQuote = rest.lastIndexOf(' "');
  if (lastQuote !== -1 && rest.endsWith('"')) {
    const next = readQuoted(rest.slice(lastQuote + 1));
    return next === undefined ? undefined : stripPrefix(next.value);
  }
  if (rest.length % 2 === 1) {
    const middle = (rest.length - 1) / 2;
    const left = rest.slice(0, middle);
    const right = rest.slice(middle + 1);
    if (rest[middle] === " " && stripPrefix(left) === stripPrefix(right)) {
      return stripPrefix(right);
    }
  }
  return undefined;
}

interface FileEntry {
  /** From `diff --git`, `rename to` or `copy to`: a fallback for a file with no `+++`. */
  headerPath?: string;
  /** From `+++` or `deleted file mode`; `null` when the file was deleted. */
  newPath?: string | null;
  /** Whether this entry's `---`/`+++` pair has been read. */
  hasLineHeaders?: boolean;
  /** New-side lines its hunks add, in order. */
  added: LineRange[];
}

function entryPath(entry: FileEntry): string | undefined {
  if (entry.newPath === null) return undefined;
  return entry.newPath ?? entry.headerPath;
}

/** Record new-side `line` as added, extending the last run when it continues it. */
function addLine(added: LineRange[], line: number): void {
  const last = added.at(-1);
  if (last !== undefined && last.end === line - 1) last.end = line;
  else added.push({ start: line, end: line });
}

/** Parse the files a unified diff changes, and the lines it adds to each. */
export function parseDiffFiles(text: string): DiffFiles {
  const lines = text.split(/\r?\n/);
  const entries: FileEntry[] = [];
  let current: FileEntry | undefined;
  let oldRemaining = 0;
  let newRemaining = 0;
  let newLine = 0;
  let combined = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;

    // Inside a hunk: consume by count. A `\ No newline at end of file`
    // marker belongs to neither side.
    if (oldRemaining > 0 || newRemaining > 0) {
      if (line.startsWith("\\")) continue;
      const marker = line[0];
      if (marker === "-") oldRemaining--;
      else if (marker === "+") {
        if (current !== undefined) addLine(current.added, newLine);
        newRemaining--;
        newLine++;
      } else {
        oldRemaining--;
        newRemaining--;
        newLine++;
      }
      continue;
    }

    if (line.startsWith("diff --git ")) {
      const path = gitHeaderNewPath(line.slice("diff --git ".length));
      current = {
        added: [],
        ...(path === undefined ? {} : { headerPath: path }),
      };
      entries.push(current);
      continue;
    }

    if (line.startsWith("rename to ") || line.startsWith("copy to ")) {
      const raw = line.slice(line.indexOf(" to ") + 4);
      const path = headerPath(raw);
      if (current !== undefined && path !== undefined) {
        current.headerPath = path;
      }
      continue;
    }

    if (line.startsWith("deleted file mode ")) {
      if (current !== undefined) current.newPath = null;
      continue;
    }

    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      // A diff without `diff --git` lines (plain `diff -u`, some forges)
      // starts each file here instead.
      if (current === undefined || current.hasLineHeaders === true) {
        current = { added: [] };
        entries.push(current);
      }
      const raw = lines[index + 1]!.slice(4);
      const path = headerPath(raw);
      current.hasLineHeaders = true;
      if (path === DEV_NULL) current.newPath = null;
      else if (path !== undefined) current.newPath = stripPrefix(path);
      index++;
      continue;
    }

    const hunk = HUNK_HEADER.exec(line);
    if (hunk !== null) {
      oldRemaining = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newLine = Number(hunk[2]);
      newRemaining = hunk[3] === undefined ? 1 : Number(hunk[3]);
    } else if (COMBINED_HUNK_HEADER.test(line)) {
      combined = true;
    }
  }

  // A diff can name one file twice (two diffs concatenated), so its lines are
  // gathered across entries.
  const addedLines = new Map<string, LineRange[]>();
  for (const entry of entries) {
    const path = entryPath(entry);
    if (path === undefined || path === "") continue;
    addedLines.set(path, [...(addedLines.get(path) ?? []), ...entry.added]);
  }
  return {
    paths: [...addedLines.keys()],
    addedLines,
    combined,
    recognized: entries.length > 0,
  };
}
