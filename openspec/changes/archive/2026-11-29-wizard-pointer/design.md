## Decisions

**One guard, read once.** `shouldLaunchWizard` becomes `wizardBlocker(...) === undefined`, and the preamble and `init` both read the same context (`stdout.isTTY`, `stdin.isTTY`, `CI`). `CI` is checked first, matching the launch guard, so a pseudo-terminal with `CI` set is reported as CI.

**The preamble keeps its first line.** `Taskless CLI — non-interactive context detected.` stays the same in every case, so anything matching it still matches; only the second line varies with the reason.

**The `init` hint sits above the telemetry notice.** The uncommitted-files notice must stay directly above the onboarding trailer, and the trailer must stay last, so the hint goes before both.

**The pure functions carry the text.** A spawned CLI is never on a TTY, so the TTY half of the `init` hint cannot be exercised end to end in a test. The text is unit-tested, a spawned `init` asserts the hint is absent, and a spawned bare run with `CI=true` asserts the CI wording.
