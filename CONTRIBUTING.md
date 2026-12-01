# Contributing

## Layout

```
.cursor-plugin/plugin.json   Plugin manifest
skills/ssojet/SKILL.md       Router skill
skills/ssojet/references/    Framework, feature, API, and pattern guides
rules/                       Cursor rules
commands/                    Slash commands
assets/logo.png              Marketplace logo
scripts/                     Development checks (Cursor does not run these)
```

## Prerequisites

- Node.js 20.9 or later, with npm
- `curl`, for the link check
- `openssl`, for the sample tests
- Go, for the Go sample test

## Checks

Run all of these before you open a pull request:

```bash
bash scripts/check.sh          # manifest, frontmatter, references, relative links, banned content
bash scripts/check-links.sh    # SSOJet links return HTTP 200
node scripts/test-samples.mjs node
node scripts/test-samples.mjs nextjs
node scripts/test-samples.mjs go
```

The sample tests build an app from the code blocks in a framework guide, install its dependencies from public registries into a temporary folder, and run a login against a local mock OIDC server on port 3123. They cover a successful login, a protected route, a tampered `state`, and a missing session. They do not contact an SSOJet tenant.

## Test in Cursor

1. Copy the repository to `~/.cursor/plugins/local/ssojet`. A symlink loads only if its target is inside `~/.cursor/plugins/local`.
2. Run **Developer: Reload Window**.
3. In **Customize**, confirm the skill, the rule, both commands, and the logo.
4. In a sample project, run `/ssojet-add-sso` and `/ssojet-debug`.

## Writing guides

- Verify endpoints, parameters, and library APIs against live documentation: [documentation index](https://ssojet.com/docs/llms.txt) and [API reference](https://api-docs.ssojet.com). If the documentation does not settle a point, say so in the guide. Do not guess.
- Use placeholders only. Never commit a real client ID, secret, or token.
- Keep the requirements in `rules/ssojet-security.mdc` and `references/pattern-security.md`.
- Name every new reference file in `SKILL.md`; `check.sh` fails otherwise.
- In the Node.js, Next.js, and Go guides, the first line of a tested code block is `// <path>`. The sample tests use that line to place the file.

## Releasing

Cursor reviews the first release and every update.

1. Update `version` in `.cursor-plugin/plugin.json` and add an entry to `CHANGELOG.md`.
2. Run the checks and test in Cursor.
3. Confirm the Git history holds no credentials. This command must print `0`:

   ```bash
   git log -p --all | grep -cE 'cli_[a-z0-9]{12,}'
   ```

4. Push to `main`.
5. For the first release, submit the repository at https://cursor.com/marketplace/publish. For updates, follow the publisher instructions from the Cursor team.
6. After approval, tag the release (for example `v1.0.0`) and push the tag.
