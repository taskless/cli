# @taskless/vale-grammars

The tree-sitter grammar modules that [Vale](https://vale.sh) uses to read
comments in source code, redistributed as an npm package so that
`@taskless/cli` can hand them to Vale with no download step at install or lint
time.

Since Vale 3.27.0 these grammars are WebAssembly modules that ship separately
from the Vale executable, and Vale normally installs them with `vale sync`.
Without them Vale finds comments by their delimiters, which lints linter
directives such as `//nolint` as prose and misses a one-line CSS `/* … */`
comment. `@taskless/cli` names this package's `grammars/` directory to Vale
through `VALE_GRAMMARS_PATH` instead.

## What the published tarball holds

`grammars/<name>.wasm` for every grammar upstream publishes with the Vale
release, this README, Vale's upstream `LICENSE`, and `package.json`. Nothing
else: no `bin` entry, no JavaScript, and no lifecycle script.

There is one package for every platform, with no `os` or `cpu`, because a
WebAssembly module is the same bytes on every host. A grammar therefore cannot
be one version on macOS and another on Linux.

## Versioning

Published versions are `<valeVersion>-<yyyymmddhhmmss>`: the Vale release the
grammars came from, and when they were packaged. `@taskless/cli` pins this
package exactly, next to Vale's own `@vale-cli/vale-<os>-<cpu>` packages at the
same Vale release.

The `version` field in the repository is the placeholder `0.0.0`. The release
workflow overwrites it with the stamped version immediately before packing, and
the placeholder is never itself published.

## Where the grammars come from

The modules are not stored in this repository. `.github/workflows/release-vale.yml`
downloads each `grammar-<name>.zip` from the upstream Vale release, checks the
archive's SHA256 against the digest GitHub recorded when the asset was uploaded,
refuses to go further on a mismatch, and only then reads the one `.wasm` member
out of it. Before publishing, it runs Vale's own binary for that release with
the packed grammars over every kind of source file the CLI lints.

Upstream's `vale_<version>_checksums.txt` does not cover these archives, so the
digests come from the releases API, where anyone can read them back.

## License

Vale is MIT licensed, Copyright (c) 2016 Joseph Kato (errata-ai). The upstream
`LICENSE` ships in this package unmodified. Each grammar module is compiled by
the Vale project from the corresponding tree-sitter grammar, and upstream
distributes the modules without separate license files. This package
redistributes that build and is not affiliated with or endorsed by the Vale
project.
