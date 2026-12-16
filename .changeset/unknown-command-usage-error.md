---
"@taskless/cli": patch
---

A command the CLI does not have, such as `taskless rule bogus`, is now reported as a usage error. The message names the commands that do exist, the usage of the command you reached is printed, and `--json` gets an `INVALID_INPUT` envelope on stdout. It used to print only ``Unknown command `bogus` ``, with nothing on stdout even under `--json`. A command group run with no command, such as `taskless rule`, is answered the same way. The exit code is still 1.
