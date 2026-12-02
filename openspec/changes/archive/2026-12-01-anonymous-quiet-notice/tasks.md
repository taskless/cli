## 1. Quiet anonymous notice

- [x] 1.1 In `planCheck`, return a plan with no notice when `--anonymous` is set and no runtime rules were discovered
- [x] 1.2 Test: `--anonymous` without runtime rules prints no notice, in text and `--json`
- [x] 1.3 Test: `--anonymous` with runtime rules still prints the notice naming the skipped rules
- [x] 1.4 Update the `cli-check` spec requirements for `--anonymous` and the unverified notice
