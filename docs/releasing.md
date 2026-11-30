# Release Guidelines

## Versioning

Use `MAJOR.MINOR.PATCH` version numbers based on the impact of changes on users.

- **MAJOR**: Changes that substantially affect users' ability to continue using the application, such as removing support for a platform or a major feature, or making existing user data unusable.
- **MINOR**: Additions or enhancements to user-facing functionality and changes to existing functionality or its use that do not qualify as MAJOR, including backward-incompatible changes with limited impact, such as reorganizing settings.
- **PATCH**: Bug fixes, UI and UX improvements, wording and display format improvements, performance improvements, security fixes, and dependency updates affecting the distributed application, while preserving existing functionality.
- **NONE**: Changes with no user impact, such as documentation, development tooling, CI, and internal refactoring.

Distinguish MAJOR and MINOR by the impact on users' continued use, not solely by backward compatibility. Distinguish MINOR and PATCH by whether a change adds or changes functionality or operations available to users, or improves the quality of existing functionality.

Classify changes by their impact on users, not by their size, implementation difficulty, or issue type.

Git tags use the `vMAJOR.MINOR.PATCH` format and are the source of truth for release versions.

Update the application version in `package.json` and synchronize `package-lock.json` through a dedicated commit on `main` before releasing.

Allow the dedicated release GitHub App to bypass pull request and pre-merge check requirements for version update commits. Keep branch protection requirements unchanged for other actors.

## Pull Requests

Assign exactly one release label to each pull request before merging.

| Label           | Release impact          |
| --------------- | ----------------------- |
| `release:major` | MAJOR version increment |
| `release:minor` | MINOR version increment |
| `release:patch` | PATCH version increment |
| `release:none`  | No release required     |

Validate release labels before merging.

## Release Frequency

Run automated releases once a day to reduce update frequency for users.

Allow manual releases when changes need to be distributed sooner.

Select a source commit on `main` before calculating the release version. Include all changes merged into `main` since the previous release, up to that commit.

Only the changes required to update the application version may be added to the selected source commit for the release.

If `main` advances before the version update commit can be applied, abandon the release plan without publishing. Do not expand the scope of an existing release plan or rewrite branch history.

Once the release commit is determined, use that exact commit throughout the release process, regardless of subsequent changes to `main`.

Determine the next version automatically using the highest release impact among the included pull requests. Increment the version once, regardless of the number of pull requests.

Skip the release if no changes require one.

## Distribution

Release the web and native applications from the same source commit with the same version number.

Build applications using the committed version without modifying it during the build.

Ensure that the release tag and distributed applications match the application version recorded in the tagged source commit.

Deploy the web application to GitHub Pages and distribute native application packages through GitHub Releases.

Generate release notes automatically from the included pull requests.
Include links to the web application and desktop installers in the generated release notes.

### Desktop Updates

Keep the updater signing key in the restricted `TAURI_SIGNING_PRIVATE_KEY` Actions secret and maintain a secure backup. The public key embedded in the app must match the signing key used by release builds. Plan any key rotation to preserve the update path for installed versions.

Publish `latest.json`, the signed update payloads, and their signatures alongside the desktop installers. The manifest must identify the same release version as the packages and point to assets on that release tag. Include the Windows NSIS installer, both macOS application archives, and the Linux DEB package as update payloads.

### Third-Party Licenses

Include the required license texts, copyright notices, and attribution notices for distributed third-party software and assets in web and native distributions.

Automatically collect and maintain license information using existing tools, including combinations of standard package manager and general-purpose file operation tools. Additional entries for components that are not distributed are acceptable.

Do not implement custom license collection, supplementation, or filtering logic. Do not manually maintain license documents or package lists.

## Release Validation and Recovery

Verify that the calculated release version matches the committed application version at the selected release commit.

Require successful CI checks for the release commit and successful builds for all distribution targets before publishing.

Do not run releases concurrently or publish an older release after a newer one.

If publishing fails partially, complete the same release before starting another release.

If the `prepare-release` job fails, verify that publication of the same release has not started, delete any remaining draft for that release, and rerun the failed job in the same workflow run.

If Pages deployment fails, keep the draft and rerun the failed job in the same workflow run.

If GitHub Release publication fails, check its actual publication status. If it is unpublished, rerun the failed job in the same workflow run. If it is already published, do not publish it again.

Do not modify published release tags or replace published application packages with different builds. Release subsequent fixes under a new version.
