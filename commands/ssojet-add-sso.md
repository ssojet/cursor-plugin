---
name: ssojet-add-sso
description: Add "Sign in with SSO" to this app with SSOJet, keeping the existing login working.
---

# Add SSOJet SSO

Use the `ssojet` skill with intent **integrate**. Any text after the command names the framework or adds requirements.

1. Detect the framework from the project files. If it is unclear, ask.
2. Load the matching framework guide and the security guide.
3. Before editing, list the files you will create or change and the dashboard values the developer must create: application type, redirect URI, client ID, issuer URL.
4. Add SSO alongside the current login. Do not remove or rewrite existing authentication.
5. Add placeholders to `.env.example`. Name each variable the developer must set. Do not invent values.
6. Run the project's existing tests, then give manual test steps, including this rejection test: start an SSO login, stop at the SSOJet sign-in page, open the callback URL with `?code=test&state=wrong` in the same browser, and expect the login to be rejected.
