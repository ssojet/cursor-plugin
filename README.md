# SSOJet for Cursor

Add enterprise SSO login, machine-to-machine authentication, and B2B team management to any app with [SSOJet](https://ssojet.com).

## Install

In Cursor, open **Customize**, search for **SSOJet**, select **Install**, and choose project or user scope.

To run it from source:

```bash
git clone https://github.com/ssojet/cursor-plugin ~/.cursor/plugins/local/ssojet
```

Then run **Developer: Reload Window**. On Enterprise plans, an admin must first turn on **Allow local plugin imports**.

## Use

Ask in plain language:

- "Add Sign in with SSO to my Next.js app"
- "Set up team and tenant management with SSOJet"
- "Why is my SSOJet callback failing with invalid_grant?"

Or use a command:

| Command | What it does |
|---|---|
| `/ssojet-add-sso` | Detects the framework and adds SSO next to your existing login |
| `/ssojet-debug` | Finds the cause of a login, callback, or API error |

## Included

| Component | Coverage |
|---|---|
| Skill `ssojet` | Next.js, React, Angular, Node/Express, Python/Flask, Go, ASP.NET Core, Spring Boot, Laravel, PHP, Android, iOS, generic OIDC |
| | Machine-to-machine, team management, users, tenants, roles, permissions, invitations, reading directory sync (SCIM) data |
| Rule `ssojet-security` | Applied when the agent handles credentials, tokens, or sessions |

## Configuration

The plugin needs no credentials to install. When you integrate, create an application in the SSOJet dashboard. Your app needs these values:

| Variable | Value |
|---|---|
| `SSOJET_ISSUER_URL` | Issuer URL, for example `https://your-project.auth.ssojet.com/` |
| `SSOJET_CLIENT_ID` | Application client ID |
| `SSOJET_CLIENT_SECRET` | Server apps only. Never ship it to a browser or mobile app |
| `SSOJET_REDIRECT_URI` | Your callback URL, registered in the dashboard |
| `SSOJET_MGMT_CLIENT_ID` | Requesting the Management API token (team, tenant, user, and role features) |
| `SSOJET_MGMT_CLIENT_SECRET` | Requesting the Management API token. Server side, never in a browser or mobile app |
| `SSOJET_M2M_CLIENT_ID` | Machine-to-machine calls to your own API only |
| `SSOJET_M2M_CLIENT_SECRET` | Machine-to-machine calls to your own API only. Server side, never in a browser or mobile app |

The two `SSOJET_MGMT_` values are separate from the login application's client ID and secret.

Where the values go depends on the framework:

- **Node/Express, Next.js, Python/Flask, Go, Laravel:** environment variables with the names above. All but Laravel also need a session secret, named in the guide.
- **Spring Boot:** client ID and secret from environment variables, issuer URL in `application.yml`.
- **ASP.NET Core and PHP:** `appsettings.json` and `config.php`. Keep the client secret out of source control.
- **React, Angular, Android, iOS:** the app's own configuration code. No client secret.

## Links

- Documentation: https://ssojet.com/docs
- API reference: https://api-docs.ssojet.com

## Development

```bash
bash scripts/check.sh
bash scripts/check-links.sh
node scripts/test-samples.mjs node    # also: nextjs, go
```

## License

MIT
