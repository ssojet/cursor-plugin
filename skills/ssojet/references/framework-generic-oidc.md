# SSOJet OIDC: framework-agnostic flow

> **Load for:** intent integrate when no framework file matches, or when the developer wants the raw OIDC flow

Use a maintained OIDC library for your language. Hand-written token validation is the last resort.

## 1. Values you need

| Variable | Where it comes from |
|---|---|
| `SSOJET_ISSUER_URL` | Dashboard, **Applications → Advanced → Endpoints**. Example: `https://your-project.auth.ssojet.com/` |
| `SSOJET_CLIENT_ID` | Dashboard, your application |
| `SSOJET_CLIENT_SECRET` | Dashboard. Server apps only |
| `SSOJET_REDIRECT_URI` | Your callback URL, registered in the dashboard |

Read every endpoint from `<issuer>/.well-known/openid-configuration`. Current paths are `/authorize`, `/oauth2/token`, `/userinfo`, and `/.well-known/jwks.json`.

## 2. Flow

1. **Start.** Generate `state`, `nonce`, and a PKCE `code_verifier` with a secure random generator. Store them server-side or in a signed, `HttpOnly` cookie.
2. **Redirect** to the authorization endpoint with `response_type=code`, `client_id`, `redirect_uri`, `scope=openid profile email`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`, and optionally `login_hint`.
3. **Callback.** Reject the request unless `state` matches. Use the stored values once.
4. **Exchange** the `code` at the token endpoint with `grant_type=authorization_code`, `redirect_uri`, and `code_verifier`, plus client authentication for server apps.
5. **Validate** the `id_token`: signature (`RS256`, keys from JWKS), `iss`, `aud`, `exp`, `nonce`.
6. **Create a new session** keyed on the `sub` claim.

## 3. Logout

Discovery publishes no logout endpoint. Clear the local session.

## 4. Existing password login

Keep it working. Add SSO as a separate start route (and the callback), and switch the login form to that route only when the user picks SSO. Do not send the password to the SSO route. Show a fixed error message on failure; never echo query parameters into the page.

## 5. Test

1. Sign in with a password and confirm nothing changed.
2. Sign in with SSO and confirm a new session is created.
3. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open your callback URL with `?code=test&state=wrong` and confirm the login is rejected.
