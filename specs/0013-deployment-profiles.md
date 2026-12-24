# 0013: Deployment profiles (`--profile`)

**Status:** draft 2, every open question decided (see "Decisions"). Only the adapter's skip is built (1.0.1).

A team that moves a classic site with `pac pages upload` gives each stage its own values with a **deployment profile**: `deployment-profiles/<name>.deployment.yml` in the site folder, used with `pac pages upload --deploymentProfile <name>`. A profile replaces column values on records by GUID while uploading. It's Microsoft's way to keep per-stage values on the upload track, and the only way for a standard data model site, which can't use environment variables ([Manage environment-specific values](https://learn.microsoft.com/power-platform/alm/power-pages/environment-specific-values)).

Today pageslens checks the folder as it is, which is what no stage gets once a profile applies:

- A profile can turn on `Webapi/contact/enabled`, widen `Webapi/contact/fields` to `*`, or turn on open registration for prod. `lint`, `test` and `diff` don't see it.
- A profile can hold a secret as plain text. Learn's own example gives `Authentication/OpenAuth/Facebook/Secret` a literal value. `setting-secret-value` doesn't look in profiles. (It wouldn't match that name either: a downloaded site calls the setting `Authentication/OpenAuth/Facebook/AppSecret`, which the rule does match.)
- A profile isn't limited to site settings: it can change any column of any record it names, a table permission's privileges or scope included.
- Since 1.0.1 the classic adapter skips `deployment-profiles/`, so nothing in the folder is checked. Before that it read `test.deployment.yml` as a record of kind `deployment` with no id, since the name fits `<base>.<kind>.yml`. A valid profile changed no results, but one that wasn't valid YAML stopped pageslens with exit 2 (checked on 2026-12-22 with 1.0.0 on a copy of `test/fixtures/registration/`).

This spec adds `--profile <name>`: apply one profile to the site before checking it. It's the upload track's counterpart of `--settings` ([0010](0010-deployment-settings.md)), which covers the solution track.

## What we know

### The file

Learn describes it in three places: [Use deployment profile](https://learn.microsoft.com/power-pages/configure/power-platform-cli#use-deployment-profile), the [CLI tutorial](https://learn.microsoft.com/power-pages/configure/power-platform-cli-tutorial#upload-the-changes-using-deployment-profile) and [Manage environment-specific values](https://learn.microsoft.com/power-platform/alm/power-pages/environment-specific-values) (all read 2026-11-30). Its example:

```yaml
adx_sitesetting:
  - adx_sitesettingid: 4ad86900-b5d7-43ac-1234-482529724970
    adx_value: ${OS.FacebookAppId}
    adx_name: Authentication/OpenAuth/Facebook/AppId
  - adx_sitesettingid: 5ad86900-b5d7-43ac-8359-482529724979
    adx_value: contoso_sample
    adx_name: Authentication/OpenAuth/Facebook/Secret
adx_contentsnippet:
  - adx_contentsnippetid: b0a1bc03-0df1-4688-86e8-c67b34476510
    adx_name: PowerBI/contoso/sales
    adx_value: https://powerbi.com/group/contoso/sales
```

What it shows:

- **Top-level keys are table names**, `adx_`-prefixed as in a classic download, whatever the `--modelVersion` (Learn's examples use 2).
- **Each entry names a record by its id key** (`adx_<table>id`) and lists the columns to replace. Learn says "the table (entity) name with table ID, list of attributes, and the values that you want to override".
- **`${OS.Name}` reads an operating system environment variable** at upload time. In CI it's set from a pipeline secret. Offline, its value is unknown.
- **`adx_name` is in every example.** It isn't clear whether it's there for the reader or whether the upload renames the record too.

### Where it applies

- Only `pac pages upload`, so only a classic download (`site.layout` classic, `site.format` classic-download). `upload-code-site` has no `--deploymentProfile` ([pac pages](https://learn.microsoft.com/power-platform/developer/cli/reference/pages); [alm-story.md](research/alm-story.md) checked this on 2026-10-23). A solution gets its per-stage values from a deployment settings file.
- The GitHub `upload-paportal` action takes `deployment-profile`. The Azure DevOps Upload PAPortal task doesn't, so Learn says to run `pac pages upload --deploymentProfile` in a script step ([Build Tools](https://learn.microsoft.com/power-platform/alm/power-pages/build-tools)).
- The pac reference says `--deploymentProfile` "Defaults to 'default'". If that means `deployment-profiles/default.deployment.yml` applies to every upload without the flag, pageslens applies it too, once that's checked (decision 3).
- Learn names the file `.deployment.yml` in most places and `.deployment.yaml` in the parameter tables. Which ones pac reads isn't known.

### Not known yet

These need a `pac pages upload` into an environment ("Verification owed"):

1. Whether `default.deployment.yml` applies when the flag is left out.
2. Which columns a profile can change: any column, `adx_name`, the relationship lists (`adx_entitypermission_webrole`).
3. What the upload does with an entry for a record the site doesn't have: skip it, fail, or create it.
4. What `${OS.Name}` gives when the variable isn't set: an error, an empty value, or the text as written.
5. Whether a delta upload applies the profile to a record whose file hasn't changed. A cross-environment upload is always a full upload ([Understand delta and full uploads](https://learn.microsoft.com/power-platform/alm/power-pages/source-control-developer-tools#understand-delta-and-full-uploads)), so this only matters when uploading back to the environment the site came from.

## Design rules

- **Offline.** The profile is a file in the site folder, or in a commit for `diff`. pageslens never reads `${OS.*}` from its own environment: in CI those are secrets.
- **One stage per run**, as with `--settings`. Several stages are several runs (a CI matrix).
- **Nothing new to learn.** A profiled value is a field like any other: the same rules, policy statements and diff kinds. Messages say where it came from.
- **Unknown stays unknown.** `${OS.*}` makes a value unknown. Never guess.

## Design

### Command line

`--profile <name>` on `lint`, `test` and `diff`:

```
pageslens lint . --profile prod
pageslens test . --profile prod
pageslens diff origin/main HEAD --site portal --profile prod
```

- The name is pac's: pageslens reads `<site>/deployment-profiles/<name>.deployment.yml`, so the same word goes to both tools (decision 1).
- Without the flag no profile is applied, `default` included, until pac's own default is checked. If pac applies `default.deployment.yml` on every upload, pageslens will too, and the header will name it (decision 3).
- One profile per run. Checking every stage is a CI matrix (decision 2).
- A missing file, YAML that isn't a mapping of table names to lists of mappings, or an entry without its id key is exit 2, like a bad config.
- On a code site or a solution, `--profile` is exit 2: "deployment profiles apply to `pac pages upload` only; use `--settings` with a deployment settings file". So is `--profile` with `--settings`: a site goes to a stage by one track (decision 5).
- `docs` and `align` don't take it. `docs` for the reasons in 0010, decision 4. `align` compares a download with a solution, which is the other track.

### Applying the profile

A profile changes raw fields, and any record kind, so it applies to the records the adapter read before they're typed. That's the step between `readRecordFiles` and `buildSite` in `src/adapters/common.ts`, not a function on the typed model as `applySettings` is:

- The table name gives the kind: `adx_<kind>`, or the other way round through `ID_KEYS` where the names differ (`adx_entitypermission` is `tablepermission`).
- The record is found by id, ignoring case.
- Each other key in the entry replaces the record's field of that name. A key the record doesn't have is added. That includes `adx_name` and the relationship lists, so a profile can rename a setting or change a permission's roles (decision 6).
- A record that takes a value from the profile remembers the profile's path, so messages can name it.

| In the profile                                  | Result                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| A plain value                                   | The field takes it                                                 |
| `${OS.Name}` anywhere in a site setting's value | The value is `unknown`, as for a variable-backed setting today     |
| `${OS.Name}` in any other field                 | Exit 2: pageslens can't say what the field is (decision 7)         |
| An entry for a record the site doesn't have     | A lint finding, `profile-record-missing` (decision 4)              |
| A table pageslens doesn't model                 | Applied to the raw record and otherwise ignored (content snippets) |

`settingValue` and `unknownValue` in `src/graph/describe.ts` gain the case: `"true" from deployment profile prod` and `from ${OS.ContactApi} in deployment profile prod, which isn't known offline`.

### The adapter, without `--profile`

Shipped in 1.0.1: the classic adapter skips `deployment-profiles/`, as every adapter skips `.portalconfig/`, because the files aren't site records. Without `--profile` that stays as it is, except that `lint` reads the profiles to look for secrets (decision 9). A broken profile must not stop a plain `lint` again.

`listFiles` leaves the folder out, so `--profile` and the secrets check read their files from the file source by path. [Getting started](../docs/getting-started.md#the-site-folder) says pageslens checks the values in the download, not a stage's; that sentence changes when `--profile` ships.

### `lint`

The rules run on the profiled site. Three changes:

- A finding about a value that came from the profile points at the profile file, not the record's file, since the fix goes there. The message names both (decision 8).
- New rule `profile-record-missing` (warning, runs only with `--profile`): a profile entry whose record isn't in the site. It's usually a record deleted or recreated with a new GUID, so the stage silently keeps the downloaded value. A config `ignore` can take it (decision 4).
- `setting-secret-value` reads every profile in the folder on a plain `lint`, and names the profile in the message. A committed secret leaks whichever stage runs. No other rule does this, as every other rule needs one stage's view (decision 9).

### `test`

Unchanged apart from the values. A statement that fails on an unknown value says it comes from `${OS.Name}` in the profile.

### `diff`

The profile is read on each side, from the folder or from the commit at the same path. A pull request that only changes `deployment-profiles/prod.deployment.yml` then shows as access changes, with no new change kind. A side without the file reads it as empty; a file on neither side is exit 2.

### Output

The text header names the profile (`Profile: prod (deployment-profiles/prod.deployment.yml)`), and the JSON gains `site.profile`, a new field, so `version` stays 1. SARIF needs nothing new: findings already carry their file.

### The Action

A `profile` input, passed to `lint`, `test` and `diff`, as `settings` is. With a matrix over stages, the README's advice for `settings` applies: turn `comment` off on all but one.

## Tests and fixtures

- `test/fixtures/profiles/`: a small classic download with `deployment-profiles/` holding `prod.deployment.yml` (turns on Web API with `*` fields, a literal `AppSecret`, which a plain `lint` finds too, widens a permission's scope), `test.deployment.yml` (clean), one with `${OS.*}`, one with an entry for a missing record, and one that isn't valid YAML, which a plain `lint` gets past. YAML takes a `#` comment, so each entry names what it's for.
- A copy of a real `pac pages download` with a profile that `pac pages upload` accepted, once one is at hand ("Verification owed"). `test/fixtures/classic/` stays as it is.
- A `test/fixtures/diff/profile/` pair where only the profile changes.
- Policy cases for the same site under each profile.
- `profile-record-missing` has to fire on a fixture, as every rule does. `broken` is a code site, so it goes with `profiles` the way the classic-only page rules go with `classic-pages`.

## Decisions

The maintainer took the recommendation on each question (2026-12-22).

1. **The flag: a profile name, or a file path?** Decided: the name, `--profile prod`. It matches `pac pages upload --deploymentProfile prod`, the file has a fixed place, and a name can't point outside the site. A path is what `--settings` takes; `--deployment-profile` was the longer alternative, closer to pac.
2. **`--all-profiles`?** Decided: no, a CI matrix, as for `--settings` (0010, decision 5). One run checking every profile would mean every finding and report gains a profile column.
3. **The `default` profile without the flag.** Decided: apply it and say so in the header, once it's checked that pac does. Until then, only with `--profile default`.
4. **A profile entry for a record the site doesn't have: a warning rule, or exit 2?** Decided: the `profile-record-missing` warning. It's a real mistake but not a broken input, and a config `ignore` can take it.
5. **`--profile` with `--settings`.** Decided: exit 2, until a team shows a case for both. A classic download can have variable-backed settings, but a site goes to a stage by one track.
6. **Fields a profile may change.** Decided: apply every key as written, `adx_name` and relationship lists included, until pac's behaviour is checked. A profile that renames a setting or changes a permission's roles is what a reviewer needs to see, and a mismatch with pac is a bug report, not a guess that hides a change.
7. **`${OS.*}` outside a site setting's value: exit 2, or an unknown record?** Decided: exit 2, until someone needs it. Only site settings have an unknown value today; extending it to permissions touches the access graph, `test` and `diff`.
8. **Where a finding from a profiled value points: the profile, or the record's file?** Decided: the profile, since that's the line to change. The message names both.
9. **Checking every profile for secrets without `--profile`?** Decided: yes, for `setting-secret-value` only, naming the profile in the message. A secret in a committed profile leaks whichever stage runs; every other rule needs one stage's view.

## Verification owed

The five questions in "Not known yet", with a test environment and `pac pages upload --deploymentProfile`. The build doesn't have to wait for them, except for applying `default` without the flag (decision 3). Where pac turns out to do something else, decisions 6 and 7 follow it.

## Sources

- [0010](0010-deployment-settings.md), the solution track's per-stage values
- [alm-story.md](research/alm-story.md), why code sites don't upload to every stage
- Learn: [Use deployment profile](https://learn.microsoft.com/power-pages/configure/power-platform-cli#use-deployment-profile), [CLI tutorial](https://learn.microsoft.com/power-pages/configure/power-platform-cli-tutorial#upload-the-changes-using-deployment-profile), [Manage environment-specific values](https://learn.microsoft.com/power-platform/alm/power-pages/environment-specific-values), [pac pages](https://learn.microsoft.com/power-platform/developer/cli/reference/pages), [Build Tools](https://learn.microsoft.com/power-platform/alm/power-pages/build-tools), [GitHub Actions](https://learn.microsoft.com/power-platform/alm/power-pages/github-actions), [Source control and branching](https://learn.microsoft.com/power-platform/alm/power-pages/source-control-developer-tools) (all read 2026-11-30)
