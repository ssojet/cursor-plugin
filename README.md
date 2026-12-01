# SSOJet for Cursor

![SSOJet logo](assets/logo.png)

The official [SSOJet](https://ssojet.com) plugin for Cursor. It gives the Cursor agent tested instructions for adding enterprise single sign-on (OIDC), machine-to-machine authentication, and B2B team management to your app, and for debugging those integrations.

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Set up SSOJet](#set-up-ssojet)
- [Use the plugin](#use-the-plugin)
- [Supported frameworks](#supported-frameworks)
- [Features](#features)
- [Configuration](#configuration)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [How it works](#how-it-works)
- [Support](#support)

## Requirements

- Cursor with plugin support
- An SSOJet account
- An app to integrate with, in one of the [supported frameworks](#supported-frameworks) or any language with an OIDC library

## Install

### From the Cursor Marketplace

Once the plugin is listed, open **Customize** in Cursor, search for **SSOJet**, select **Install**, and choose project or user scope.

### From source

```bash
git clone https://github.com/ssojet/cursor-plugin ~/.cursor/plugins/local/ssojet
```

Run **Developer: Reload Window**, then open **Customize** and confirm that the SSOJet skill, rule, and commands appear. On Enterprise plans, an admin must first turn on **Allow local plugin imports**.

To update a source install:

```bash
git -C ~/.cursor/plugins/local/ssojet pull
```

If you also install the Marketplace version, remove the source copy so the plugin does not load twice.

## Set up SSOJet

The plugin installs without credentials. You need these steps when the agent integrates your app:

1. In the SSOJet dashboard, open **Applications** and create an application of the type your framework guide names (for example **Regular Web App** or **Native / Mobile**).
2. Register your callback URL. It must match the URL in your code exactly. See [Supported frameworks](#supported-frameworks) for the local development defaults.
3. Copy the **Client ID**, and for server apps the **Client Secret**.
4. Copy the **Issuer URL** from **Applications → Advanced → Endpoints**. Keep the trailing slash.
5. Configure an SSO connection for the email domain you want to test. See [SSO integrations](https://ssojet.com/docs/en/enterprise-sso/integrations).

## Use the plugin

Ask the agent in plain language:

- "Add Sign in with SSO to my Next.js app"
- "Protect this internal API with machine-to-machine tokens from SSOJet"
- "Let customers create a team and invite members with SSOJet"
- "Why is my SSOJet callback failing with invalid_grant?"

Or use a command:

| Command | What it does |
|---|---|
| `/ssojet` followed by a request | Runs the skill directly |
| `/ssojet-add-sso` | Detects the framework, lists the files it will change and the dashboard values you need, then adds SSO next to your existing login |
| `/ssojet-debug` followed by the error | Finds the cause of a login, callback, token, or API error and proposes a fix |

Both named commands accept extra text, for example `/ssojet-add-sso express` or `/ssojet-debug redirect_uri_mismatch`. Remove tokens, authorization codes, and secrets from anything you paste.

Review the changes the agent makes before you commit them.

## Supported frameworks

| Framework | Library the guide uses | Local callback URL in the guide |
|---|---|---|
| Next.js (App Router) | `openid-client` 6, `jose` | `http://localhost:3000/api/auth/callback` |
| Node.js / Express | `openid-client` 6, `express-session` | `http://localhost:3000/auth/callback` |
| Python / Flask | Authlib | `http://localhost:5000/auth/callback` |
| Go | `go-oidc` v3, `golang.org/x/oauth2` | `http://localhost:8080/auth/callback` |
| ASP.NET Core | `Microsoft.AspNetCore.Authentication.OpenIdConnect` | `http://localhost:5000/auth/callback` |
| Java Spring Boot | Spring Security OAuth2 client | `http://localhost:8080/login/oauth2/code/ssojet` |
| Laravel | Socialite, `firebase/php-jwt` | `http://localhost:8000/auth/callback` |
| PHP | `jumbojett/openid-connect-php` | `http://localhost:8000/callback.php` |
| React (single-page app) | `oidc-client-ts`, `react-oidc-context` | `http://localhost:5173/auth/callback` |
| Angular (single-page app) | `angular-auth-oidc-client` | `http://localhost:4200/auth/callback` |
| Android | AppAuth | `com.example.myapp://auth/callback` |
| iOS | AppAuth | `com.example.myapp://auth/callback` |
| Anything else | Generic OIDC guide | Your own callback URL |

For Fastify, Koa, Hono, FastAPI, or Django, the agent adapts the Express or Flask guide.

## Features

| Area | Coverage |
|---|---|
| SSO login | Authorization Code flow with PKCE, added alongside existing password login |
| Machine-to-machine | Client credentials tokens for your own API and for the SSOJet Management API |
| Team management | Tenants, members, roles, multi-organization users |
| Management API | Users, tenants, roles, permissions, team invitations |
| Directory sync | Reading SCIM directories, directory users, and directory groups |
| Debugging | Redirect URI, client, grant, `state`, `nonce`, CORS, and 401 or 403 errors |

The API guides are summaries. The agent is instructed to confirm each operation against the [API reference](https://api-docs.ssojet.com) before it writes the call.

## Configuration

Your app needs these values. Use only the rows that apply to what you build.

| Variable | Used for | Value |
|---|---|---|
| `SSOJET_ISSUER_URL` | Login, machine-to-machine | Issuer URL, for example `https://your-project.auth.ssojet.com/` |
| `SSOJET_CLIENT_ID` | Login | Application client ID |
| `SSOJET_CLIENT_SECRET` | Login, server apps only | Application client secret |
| `SSOJET_REDIRECT_URI` | Login | Callback URL registered in the dashboard |
| `SSOJET_MGMT_CLIENT_ID` | Management API token | Management client ID |
| `SSOJET_MGMT_CLIENT_SECRET` | Management API token | Management client secret, server side only |
| `SSOJET_M2M_CLIENT_ID` | Calls to your own API | Machine-to-machine client ID |
| `SSOJET_M2M_CLIENT_SECRET` | Calls to your own API | Machine-to-machine client secret, server side only |

The management and machine-to-machine credentials are separate from the login application's credentials.

Management API calls also take a `client_id` query parameter. The API reference describes it only as your application client ID, so the agent asks which one your project uses and checks it with a read call before writing the rest of the integration.

Where the values go depends on the framework:

- **Node.js/Express, Next.js, Python/Flask, Go:** environment variables with the names above, plus a session secret (the guide gives its name).
- **Laravel:** environment variables with the names above.
- **Spring Boot:** client ID and secret from environment variables, issuer URL in `application.yml`.
- **ASP.NET Core and PHP:** `appsettings.json` and `config.php`. Keep the client secret out of source control.
- **React, Angular, Android, iOS:** the app's own configuration code. These apps use no client secret.

## Security

The guides and the `ssojet-security` rule direct the agent to:

- keep client secrets and management tokens on the server, out of browser code, mobile apps, logs, and Git
- use Authorization Code with PKCE (`S256`) for every login flow
- generate and verify `state` and `nonce`
- validate the ID token's signature, `iss`, `aud`, `exp`, and `nonce`
- create a new session after login and never trust an unsigned cookie
- link accounts by the `sub` claim, never by email address alone

Two limits to plan for:

- **Logout is local.** SSOJet discovery publishes no logout endpoint, so your app ends its own session and discards stored tokens.
- **Single-page apps cannot protect an API on their own.** Validate every token again in your backend.

To report a security problem in this plugin, see [SECURITY.md](SECURITY.md).

## Troubleshooting

| Problem | Check |
|---|---|
| The skill or commands do not appear | Run **Developer: Reload Window** and open **Customize**. For source installs, confirm the folder is `~/.cursor/plugins/local/ssojet` and local plugin imports are allowed |
| `redirect_uri_mismatch` | The callback URL in code and in the dashboard match in scheme, host, port, path, and trailing slash |
| `invalid_client` | Client ID and secret are correct, and public clients send no secret |
| `invalid_grant` | The code is used once, promptly, with the PKCE verifier from the same login attempt |
| Discovery returns 404 | The issuer URL is copied from the dashboard, including the trailing slash |
| Login loops back to the sign-in page | The session is saved after the callback, and cookie settings suit your local setup |

For anything else, run `/ssojet-debug` with the exact error.

## How it works

The plugin contains instructions only. It adds no MCP server, hooks, or background processes.

| Component | Purpose |
|---|---|
| [`skills/ssojet/SKILL.md`](skills/ssojet/SKILL.md) | Detects what you want to do and which framework you use, then loads only the reference files that apply |
| [`skills/ssojet/references/`](skills/ssojet/references) | Framework, feature, API, security, and error guides |
| [`rules/ssojet-security.mdc`](rules/ssojet-security.mdc) | Security requirements applied when the agent handles credentials, tokens, or sessions |
| [`commands/`](commands) | `/ssojet-add-sso` and `/ssojet-debug` |

While working, the agent may open SSOJet documentation pages to confirm details.

## Support

- Documentation: https://ssojet.com/docs
- API reference: https://api-docs.ssojet.com
- Bugs and requests: [GitHub issues](https://github.com/ssojet/cursor-plugin/issues)
- Account help: support@ssojet.com

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local testing and release steps, and [CHANGELOG.md](CHANGELOG.md) for version history.

## License

[MIT](LICENSE)
