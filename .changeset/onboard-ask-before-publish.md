---
"@taskless/cli": patch
---

Onboarding no longer publishes its report without asking. It shows the results in the conversation and asks whether you want a webpage version, which is unlisted and readable by anyone with the link. Only a yes publishes. After that, it asks separately whether to run the rules in CI. `agent report` asks the same question. The opening question now also says that feedback on the setup is sent to Taskless, and that you can decline it. `taskless report --from=<file> --preview` prints the finished results without publishing them; `--from` alone still publishes.
