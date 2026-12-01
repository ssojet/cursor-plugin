---
name: ssojet-debug
description: Diagnose a failing SSOJet login, callback, token, or Management API call.
---

# Debug SSOJet

Use the `ssojet` skill with intent **debug**. Text after the command is the error or symptom.

1. If no error text or symptom was given, ask for the exact error and the URL in the browser bar when it appears. Tell the developer to remove tokens, codes, and secrets before pasting.
2. Load the common errors guide and the guide for the detected framework.
3. Inspect the project code and configuration for the cause: redirect URI, issuer URL, client type, PKCE, `state`, `nonce`, session cookie settings. Report which environment variables are set or missing without printing secret values.
4. State the cause with the file and line that shows it. If the evidence does not settle it, say what to check next.
5. Propose the fix and apply it after the developer agrees.
