## ADDED Requirements

### Requirement: ast-grep's unused-suppression hints are not matches

ast-grep reports an `ast-grep-ignore` directive that suppresses nothing as a hint under its built-in id `unused-suppression`. The narrow loads only one runtime rule's capture rules, so a directive naming any other rule draws that hint. The CLI SHALL drop these hints from the narrow of every mode before it gates on matches, and SHALL NOT pass them to `check.ts`. A capture rule whose own id is `unused-suppression` SHALL keep its matches.

#### Scenario: A directive for another rule is the only result

- **WHEN** the scanned code holds `// ast-grep-ignore: <other-rule>` and nothing the runtime rule's capture rules match
- **THEN** the CLI SHALL NOT invoke that rule's `check.ts`
- **AND** the rule SHALL contribute no findings

#### Scenario: A directive for another rule beside real matches

- **WHEN** a runtime rule's capture rules, `anchor` or `broad`, match one file and another file holds only a directive for a different rule
- **THEN** the matches passed to `check.ts` SHALL include the first file and SHALL NOT include the second

#### Scenario: A capture rule named unused-suppression

- **WHEN** a runtime rule has a capture rule whose id is `unused-suppression`, and the scan returns its matches together with ast-grep's hints under the same id
- **THEN** the CLI SHALL pass the capture rule's matches to `check.ts` without the hints
