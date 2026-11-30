# Versioning

pageslens follows [semantic versioning](https://semver.org) from 1.0.0. A minor or patch release doesn't break a CI job or a script that worked with the release before it. Anything that could break one waits for the next major version, and its release notes say what to change.

## What stays the same within a major version

- **Commands, arguments and options.** A command, argument, option or option value isn't removed or renamed, and keeps its meaning.
- **Exit codes.** `0` passes, `1` means findings or failed requirements, `2` means pageslens couldn't run. Each command's page lists when it uses which.
- **JSON output.** A field isn't removed and doesn't change meaning, so the `version` field stays `1`. New fields can appear: read the fields you need and ignore the rest.
- **SARIF output.** The rule ids, levels and result locations stay the same.
- **Lint rules.** A rule id isn't renamed or removed, and a rule's default severity isn't raised. A new rule starts at `warning` or `info`.
- **`pageslens.config.yaml`.** A config that's valid stays valid and does the same thing.
- **`pageslens.policy.yaml`.** Every sentence keeps its form and its meaning: a policy that passes keeps passing on the same site.
- **`diff`.** A change kind isn't removed, and a change that's wider stays wider.
- **The GitHub Action.** An input or output isn't removed or renamed, and keeps its meaning.
- **Node.js.** A supported Node.js line isn't dropped before it reaches end of life. The lowest supported version within a line can rise when Node.js publishes a security release.

## What can change in any release

- **Wording.** The text output, Markdown, the pull request comment and the messages in SARIF and JSON. Scripts should read `--format json` or SARIF, not the text.
- **More findings.** A new rule, a fix that finds a mistake a rule missed, or a new layout or record kind read for the first time.
- **New things.** New commands, options, JSON fields, policy sentences, `diff` change kinds and action outputs.
- **A severity that was wrong.** When a Dataverse environment shows a rule's severity doesn't match what the platform does, the release notes give the evidence and the new severity.
- **The docs site.** Pages and headings stay where they are, so links in uploaded results keep working, but their text can change.

## Pin the version in CI

`npx pageslens` runs the latest release, so a new rule can turn a passing job into a failing one the day it ships. To choose when that happens, pin an exact version: `npx pageslens@1.0.0`, or `OOlashyn/pageslens@v1.0.0` for the action, which runs the same version from npm. Read the release notes before you move the pin.
