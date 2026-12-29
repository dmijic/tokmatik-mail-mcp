# Development and releases

Use the [prerequisites](../README.md#prerequisites). The integration command doubles as the local demo.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npm audit
```

Keep the lockfile. Inspect new registry URLs, integrity, lifecycle hooks and licenses. No dependencies or compiled binaries are vendored. The project code uses MIT. Installed packages retain their own terms. Preserve required license, copyright and NOTICE files if redistributing third-party code.

## Release procedure

1. Keep the application in a single source tree. Put each installation's settings in the host's secret store outside the checkout. Never merge deployment history or actual mailbox fixtures.
2. Review the diff, staged tree, untracked and hidden files, Git author address, workflows and package manifest. Reject symlinks, secrets, private identifiers, binary fixtures and generated files. Use an explicit source allowlist when exporting.
3. Scan a clean source tree and all commits with Gitleaks, including a separate export of the index. Inspect the contents of a source archive and scan its extracted files. Resolve findings individually. Rotate exposed credentials immediately.
4. Run all checks in a fresh clone using only the public instructions. Require an independent review of authentication, privacy and dependencies. Keep client claims tied to observed tests.
5. Update package, lockfile, server version and changelog together. Push reviewed changes to main, wait for CI, repeat checks from the public clone, inspect the archive and tag the exact tested commit. Use a GitHub source release. Deployment is a separate manual decision.
