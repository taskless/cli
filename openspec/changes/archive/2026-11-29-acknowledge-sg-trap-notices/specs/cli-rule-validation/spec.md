## ADDED Requirements

### Requirement: A rule can acknowledge a trap notice by id

Each ast-grep trap notice SHALL carry a stable id:

| id                       | Trap                                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| `ellipsis-before-comma`  | a pattern places a `$$$` metavariable directly before a `,`                      |
| `comma-before-ellipsis`  | a pattern places a `,` directly before a `$$$` metavariable                      |
| `sibling-without-stopby` | a `follows` or `precedes` relation declares no `stopBy`                          |
| `descent-without-stopby` | a `has` or `inside` relation declares neither `stopBy` nor `field`               |
| `awaited-generic-callee` | a TypeScript or Tsx callee `regex` under `field: function` has no awaited branch |

An `sg` rule SHALL be able to acknowledge a trap by listing its id in the rule file under `metadata.taskless.acknowledge`. `validate` and `verify` SHALL NOT print a notice whose id the rule acknowledges, and SHALL still print every other notice on the rule. An acknowledgement SHALL apply to the rule that declares it only.

Under `--json`, every per-rule result SHALL carry an `acknowledged` array, empty rather than absent, with one entry per silenced notice giving its `id` and the `notice` text that would have been printed.

An acknowledgement that names an id no trap carries, a `metadata.taskless.acknowledge` that is not a list of strings, or a `metadata.taskless` that holds no `acknowledge` list, SHALL draw a notice naming the known ids. It SHALL NOT fail the rule.

#### Scenario: An acknowledged awaited-generic notice is silent

- **WHEN** a `TypeScript` rule matches `kind: call_expression` with `has: { field: function, regex: '\.updateMany$' }` and declares `metadata: { taskless: { acknowledge: [awaited-generic-callee] } }`
- **THEN** `validate` SHALL report the rule as valid with no awaited-generic notice
- **AND** under `--json` its `acknowledged` SHALL hold one entry with id `awaited-generic-callee`

#### Scenario: The same rule without the acknowledgement still draws the notice

- **WHEN** the rule above omits `metadata`
- **THEN** the rule SHALL carry the awaited-generic notice
- **AND** under `--json` its `acknowledged` SHALL be empty

#### Scenario: Acknowledging one trap does not hide another

- **WHEN** a rule acknowledges `awaited-generic-callee` and also declares a `follows` relation with no `stopBy`
- **THEN** the rule SHALL carry the `follows` notice
- **AND** SHALL NOT carry the awaited-generic notice

#### Scenario: An unknown acknowledgement id draws a notice

- **WHEN** a rule lists `missing-stopby` under `metadata.taskless.acknowledge`
- **THEN** the rule SHALL carry a notice naming `missing-stopby` and the known ids
- **AND** `validate` SHALL report the rule as valid
