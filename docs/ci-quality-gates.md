# CI quality gates

The initial scaffold requires these checks to pass:
- install
- lint
- typecheck
- build

## Failure triage

- install fails -> dependency/version drift
- lint fails -> boundary/rules violation
- typecheck fails -> contract or config mismatch
- build fails -> broken scaffold entrypoints
