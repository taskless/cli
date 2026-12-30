## Context

`agent ok` is the preflight every Taskless session starts with. The installed skill runs it first and acts on what it says, so a change there must not disturb that flow.

What runs or reads `agent ok`:

- The installed skill (`skills/taskless/SKILL.md`): reads the up-to-date and out-of-date outcomes, hands the numbered steps to the user, then carries on. Stubs only point to it.
- Permission rules (`install/permissions.ts`): allow the exact command. They do not read the output.
- `check`: shares the measurement and the step text.
- `@taskless/cli/prompts`: renders the topic with no measured environment, so it says "not checked".
- Tests for the recipe, the skill body, and the measurement. No other recipe refers to it.

## Decisions

**Only add, and only at the end.** The new passage follows the whole existing report, so the existing output is an exact prefix of the new one. The steps, their order, their commands and the exit code do not change. An up-to-date project gets the same bytes as before.

**The added text ends by sending the agent back to the request.** It is the last thing the agent reads.

**A digest in the npm manifest.** npm is already the one host trusted for the version. The npm package has no CHANGELOG, the repository has no GitHub Releases, and the changelog itself is hundreds of kilobytes on a second host.

**The version lookup stays as it is.** The digest is a second request, made only when there is an upgrade, with whatever is left of the lookup's one second. A slow digest cannot take the notice away or make anyone wait longer.

**Digest text is untrusted.** Each item becomes one plain line: control and format characters and line breaks become spaces, and backticks and HTML comment delimiters are removed. The delimiters matter because recipe markers are read after values are substituted, so `<!-- include -->` in a digest would fail the render. Items are capped at 300 characters, 10 breaking and 5 other are shown, and the list sits in a fenced block labelled as data. A digest with any malformed part is dropped whole.

**A digest must name the latest version.** Otherwise it cannot describe the upgrade. A nightly carries the digest of the releases before it, so it is not asked at all.

**"Listed", not "none".** Nothing can prove that every breaking change was marked, so `check` says no breaking changes are listed.

## Risks / Trade-offs

- [A breaking change is not marked] → The bump script warns about bold text that mentions "breaking" without the marker, and the entry is reviewed in the Version Packages PR.
- [Entries before this release are never shown by `agent ok`] → Only a CLI that already has this feature reads the digest. The backfill to 0.11.0 serves `npm view @taskless/cli tasklessChanges` and drops off after 20 releases.
- [A published digest cannot be corrected] → The next release's digest carries every entry and can fix it.
