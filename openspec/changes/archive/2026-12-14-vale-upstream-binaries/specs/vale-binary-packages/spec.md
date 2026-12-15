## ADDED Requirements

### Requirement: The CLI takes the Vale binary from upstream's per-platform packages

The CLI SHALL obtain the Vale executable from the per-platform npm packages that the Vale project publishes, `@vale-cli/vale-<os>-<cpu>`. It SHALL declare every supported platform's package as an optional dependency, so that a consumer installs only the package matching its host.

Each of those dependencies SHALL be pinned to one exact upstream Vale version, the same for every platform. A range SHALL NOT be used: the Vale release a CLI user runs changes only through a reviewed change to that pin.

The CLI SHALL NOT depend on upstream's JavaScript wrapper package for running Vale. It SHALL locate the platform package's executable and run it by path, so that the binary stays usable when the consumer's package manager does not run dependency lifecycle scripts and does not hoist transitive dependencies.

#### Scenario: Only the host-matching package installs

- **WHEN** the CLI is installed on a supported host
- **THEN** only the `@vale-cli/vale-<os>-<cpu>` package matching the host's `os` and `cpu` SHALL be installed, and the remainder SHALL be skipped without failing the install

#### Scenario: Every platform pin names the same exact Vale release

- **WHEN** the CLI's dependency manifest is read
- **THEN** every `@vale-cli/vale-<os>-<cpu>` dependency SHALL be pinned to the same exact version with no range operator, and that version SHALL be the Vale release the CLI declares as its pinned Vale

#### Scenario: The binary runs under strict isolation with scripts disabled

- **WHEN** the CLI is run through an ephemeral install that disables dependency lifecycle scripts and isolates dependencies
- **THEN** the Vale engine SHALL find and run the host's upstream Vale executable

#### Scenario: A new upstream release changes no consumer until the pin moves

- **WHEN** the Vale project publishes a newer release to npm
- **THEN** installs of an already-published CLI SHALL continue to resolve the Vale release that CLI pins

### Requirement: The grammar package is released by its own workflow, tracking upstream

The grammar package SHALL be versioned and published by a workflow dedicated to it, independent of the workflow that releases packages managed by changesets. That workflow SHALL compare upstream's latest Vale release against the grammar versions already on npm. It SHALL publish only when that release is newer than the Vale component of every grammar version already published, except when a maintainer explicitly requests a republish of upstream's latest release to ship a packaging fix.

The workflow SHALL publish without a human review of digests and without an environment approval. It SHALL publish only after the grammars it fetched pass verification and the grammar test below. Human review of a new Vale release belongs to the pull request that moves the CLI's pins, because publishing the grammar package changes no consumer until that pin moves.

Because nothing else controls where a publish may run from, the restriction to the default branch SHALL be enforced twice: once by the publishing environment's configuration and once by the workflow itself.

The workflow SHALL NOT fetch, package or publish any Vale executable as part of the grammar package. It MAY install upstream's published binary package to test the grammars.

#### Scenario: Upstream unchanged publishes nothing

- **WHEN** the workflow runs and the grammar package is already published for upstream's latest Vale release
- **THEN** nothing SHALL be versioned or published

#### Scenario: Upstream falling back to an older release publishes nothing

- **WHEN** the workflow runs on its schedule and upstream's latest release is older than a Vale release whose grammars are already published
- **THEN** nothing SHALL be versioned or published

#### Scenario: A new upstream release is published without review

- **WHEN** the workflow runs, upstream has a Vale release whose grammars are not published, and the grammars pass verification and the grammar test
- **THEN** the grammar package SHALL be stamped and published in that run, with no pull request and no approval step

#### Scenario: A grammar that Vale cannot load blocks the publish

- **WHEN** upstream's Vale binary for the release, run with the fetched grammars over a file of each comment-tier extension the CLI lists, warns that a grammar is not installed, exits with an error, or does not report a finding planted in the file's comment
- **THEN** the run SHALL fail and nothing SHALL be published

#### Scenario: A publish requested from another branch does nothing

- **WHEN** a publish is requested manually from a ref other than the default branch
- **THEN** nothing SHALL be published, and this SHALL hold independently of the publishing environment's configuration

#### Scenario: Ordinary pushes do not publish the grammar package

- **WHEN** a commit is pushed to the default branch
- **THEN** the grammar package SHALL NOT be published by that push

#### Scenario: Publishing grammars changes no consumer

- **WHEN** the grammar package is published for a newer Vale release
- **THEN** already-published CLIs SHALL continue to resolve the grammar version they pin

#### Scenario: No binary is packaged

- **WHEN** a grammar package is published
- **THEN** its tarball SHALL contain no Vale executable

### Requirement: Fetched grammars are verified against upstream's recorded digests

For every upstream grammar archive, the release workflow SHALL take the SHA256 digest that the upstream release records for that asset. It SHALL refuse an asset that has no recorded digest, and SHALL refuse a release that publishes no grammar archive.

It SHALL verify every downloaded archive against that digest before unpacking it, and SHALL refuse to publish on a mismatch. Download, verification and testing SHALL happen in steps that hold no publish credential, so a credentialed step only ever handles a packed tarball whose contents already passed. The step that runs upstream's Vale executable SHALL NOT supply the tarball that is published. Grammar modules SHALL NOT be stored in version control.

#### Scenario: Grammar checksum mismatch aborts the release

- **WHEN** a downloaded grammar archive's SHA256 does not match the digest upstream's release records for it
- **THEN** the run SHALL fail and the grammar package SHALL NOT be published

#### Scenario: An asset without a recorded digest aborts the release

- **WHEN** an upstream grammar asset carries no recorded digest
- **THEN** the run SHALL fail and the grammar package SHALL NOT be published

#### Scenario: A clean checkout contains no grammar modules

- **WHEN** the repository is cloned
- **THEN** no grammar module SHALL be present in the grammar package directory

### Requirement: The grammar pin follows the upstream binary pin

The CLI's dependency on the grammar package SHALL be an exact stamped version whose Vale component equals the exact upstream Vale version the CLI pins for its binary. The grammar pin and the binary pins SHALL be moved together, by the same pull request.

An automated proposal to move the CLI to a newer Vale release SHALL be made only when both of these are published for that release: every supported platform's upstream binary package, and the grammar package. When either is missing, it SHALL propose nothing.

#### Scenario: The pins never straddle two Vale releases

- **WHEN** the pull request that moves the CLI's Vale pins is opened
- **THEN** it SHALL move the grammar pin with the binary pins, and the grammar stamp's Vale component SHALL equal the binary version

#### Scenario: Missing grammars hold back the upgrade

- **WHEN** upstream has published a newer Vale release to npm for every platform and the grammar package has not been published for it
- **THEN** no upgrade SHALL be proposed

#### Scenario: A partial upstream platform set holds back the upgrade

- **WHEN** the grammar package is published for a newer Vale release and upstream has not published that release for every supported platform
- **THEN** no upgrade SHALL be proposed

#### Scenario: A mismatched pin fails validation

- **WHEN** the grammar pin's Vale component differs from the binary pin
- **THEN** the repository's checks SHALL fail

## MODIFIED Requirements

### Requirement: Vale's grammars are published as one platform-independent package

The repository SHALL publish one npm package, `@taskless/vale-grammars`, carrying every tree-sitter grammar module that upstream publishes for one Vale release. It SHALL declare no `os` or `cpu`, so every host installs the same bytes.

The package SHALL contain only grammar modules and package metadata. It SHALL declare no `bin` entry, SHALL contain no executable JavaScript, and SHALL define no lifecycle script.

Its version SHALL be `<valeVersion>-<yyyymmddhhmmss>`, where `<valeVersion>` is the upstream Vale release the grammars came from and the prerelease identifier is the UTC release timestamp. A plain `<valeVersion>` SHALL NOT be published, so a caret or tilde range over the Vale version resolves no grammar package. A packaging fix for an already-published Vale release SHALL be possible by publishing the same Vale component with a later timestamp.

#### Scenario: Every host installs the same grammars

- **WHEN** the grammar package is installed on two hosts with different operating systems or architectures
- **THEN** both hosts SHALL receive byte-identical grammar modules

#### Scenario: The grammar version names its Vale release

- **WHEN** a grammar package version is read
- **THEN** its `major.minor.patch` component SHALL be the upstream Vale release whose grammars it carries

#### Scenario: Grammars are usable without an install step

- **WHEN** the grammar package is installed with dependency lifecycle scripts disabled
- **THEN** the grammar modules SHALL be present and readable, and the package SHALL declare no `bin` and no `scripts` entry

#### Scenario: Republishing the same Vale release is always possible

- **WHEN** a packaging fix is needed for a Vale release whose grammars have already been published
- **THEN** a new grammar package SHALL be publishable with the same `major.minor.patch` and a later timestamp

## REMOVED Requirements

### Requirement: Fetched grammars are verified against committed checksums

**Reason**: Committing digests existed so a person could review them in a pull request before a publish. A person cannot judge a digest GitHub recorded for an upstream asset, so the review is dropped, and so is the committed copy it reviewed.
**Migration**: See "Fetched grammars are verified against upstream's recorded digests". The download is still verified before unpacking, against the same digest source, read at publish time.

### Requirement: A Vale binary package is published per supported platform

**Reason**: The Vale project now publishes `@vale-cli/vale-<os>-<cpu>` itself, with the same `os`/`cpu` layout. The repository stops publishing its own copies.
**Migration**: The CLI depends on `@vale-cli/vale-<os>-<cpu>`. See "The CLI takes the Vale binary from upstream's per-platform packages". Versions of `@taskless/vale-<os>-<cpu>` already published stay installable for older CLIs that pin them, and receive no new versions.

### Requirement: Platform packages contain no code and no install scripts

**Reason**: The repository no longer builds platform packages. Upstream's packages carry the executable, `package.json`, `README` and `LICENSE`, with no `bin` and no lifecycle script. The property the CLI relies on, running the binary by path with no install step, moves to "The CLI takes the Vale binary from upstream's per-platform packages".
**Migration**: None for consumers.

### Requirement: Platform packages are versioned as timestamped prereleases

**Reason**: Upstream versions its packages as the plain Vale release (`3.29.0`). The timestamp scheme survives only for the grammar package, where it is now stated directly in "Vale's grammars are published as one platform-independent package".
**Migration**: The CLI pins `@vale-cli/vale-<os>-<cpu>` at an exact plain version.

### Requirement: Fetched binaries are verified against committed checksums

**Reason**: No binary is fetched or published by the repository any more. Integrity of the installed binary rests on the exact pin and the lockfile's integrity hash, as it does for ast-grep.
**Migration**: The manifest of committed digests is removed. Grammar archives are still verified, under "Fetched grammars are verified against upstream's recorded digests".

### Requirement: Binaries are absent from version control

**Reason**: No step places a Vale executable into the repository's working tree any more, so there is nothing for the requirement to constrain. Grammar modules keep their own clean-checkout scenario.
**Migration**: None.

### Requirement: Platform packages are released by their own workflow, tracking upstream

**Reason**: The workflow now releases only the grammar package.
**Migration**: See "The grammar package is released by its own workflow, tracking upstream".

### Requirement: Publishing a platform package changes no consumer

**Reason**: The repository publishes no platform package. The same guarantee for upstream releases is the scenario "A new upstream release changes no consumer until the pin moves". For the grammar package it follows from the exact pin in "The grammar pin follows the upstream binary pin".
**Migration**: None.

### Requirement: The grammar package is released with the platform packages

**Reason**: There are no platform packages to release it with. Pin alignment now ties the grammar stamp to upstream's binary version.
**Migration**: See "The grammar pin follows the upstream binary pin".
