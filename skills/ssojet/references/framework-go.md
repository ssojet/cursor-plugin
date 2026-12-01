# SSOJet OIDC for Go

> **Load for:** intent integrate, framework go

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Go application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing Go application (1.21+) with a login page. Current releases of the packages below need a newer Go, which Go 1.21+ downloads automatically (unless `GOTOOLCHAIN=local`), raising the `go` version in `go.mod`.
- Basic knowledge of Go's `net/http` or a web framework like `chi` or `gorilla/mux`.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required packages: `github.com/coreos/go-oidc/v3/oidc`, `golang.org/x/oauth2`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyGoApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:8080/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Go Project

#### Substep 2.1: Install Dependencies

Run the following commands to install the required packages:

```bash
go get github.com/coreos/go-oidc/v3/oidc
go get golang.org/x/oauth2
```

#### Substep 2.2: Configure Environment Variables

Set the following environment variables (or use a `.env` loader like `godotenv`):

```env
SSOJET_ISSUER_URL=https://your-project.auth.ssojet.com/
SSOJET_CLIENT_ID=your_client_id
SSOJET_CLIENT_SECRET=your_client_secret
SSOJET_REDIRECT_URI=http://localhost:8080/auth/callback
SESSION_SECRET=generate_at_least_32_random_characters
```

#### Substep 2.3: Configure OIDC Provider

**`internal/auth/oidc.go`**

```go
// internal/auth/oidc.go
package auth

import (
	"context"
	"errors"
	"os"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

var (
	OIDCProvider *oidc.Provider
	OAuth2Config oauth2.Config
	sessionKey   []byte
)

func InitOIDC() error {
	sessionKey = []byte(os.Getenv("SESSION_SECRET"))
	if len(sessionKey) < 32 {
		return errors.New("SESSION_SECRET must be at least 32 characters")
	}

	// The issuer must match the discovery document exactly, including the trailing slash.
	provider, err := oidc.NewProvider(context.Background(), os.Getenv("SSOJET_ISSUER_URL"))
	if err != nil {
		return err
	}
	OIDCProvider = provider

	OAuth2Config = oauth2.Config{
		ClientID:     os.Getenv("SSOJET_CLIENT_ID"),
		ClientSecret: os.Getenv("SSOJET_CLIENT_SECRET"),
		RedirectURL:  os.Getenv("SSOJET_REDIRECT_URI"),
		Endpoint:     provider.Endpoint(),
		Scopes:       []string{oidc.ScopeOpenID, "profile", "email"},
	}

	return nil
}
```

#### Substep 2.4: Update Login Page/UI

Create or modify your login page template (e.g., `templates/login.html`). Keep your form's current `action` for password logins and put the same value in `data-password-action`. The toggle sends the form to `/auth/login` only in SSO mode.

```html
<!-- templates/login.html -->
<!DOCTYPE html>
<html>
<head><title>Sign In</title></head>
<body>
  <div class="login-container">
    <h1>Sign In</h1>

    {{if .Error}}
      <p style="color: red;">{{.Error}}</p>
    {{end}}

    <!-- keep your existing password action -->
    <form id="loginForm" action="/login" method="POST" data-password-action="/login">
      <div>
        <label for="email">Email</label>
        <input type="email" id="email" name="email" required />
      </div>

      <div id="passwordField">
        <label for="password">Password</label>
        <input type="password" id="password" name="password" required />
      </div>

      <input type="hidden" id="isSSO" name="is_sso" value="false" />

      <button type="submit" id="submitBtn">Sign In</button>
    </form>

    <button type="button" id="ssoToggle" onclick="toggleSSO()">
      Sign in with SSO
    </button>
  </div>

  <script>
    function toggleSSO() {
      const isSSO = document.getElementById('isSSO');
      const passwordField = document.getElementById('passwordField');
      const submitBtn = document.getElementById('submitBtn');
      const ssoToggle = document.getElementById('ssoToggle');

      const form = document.getElementById('loginForm');

      if (isSSO.value === 'false') {
        isSSO.value = 'true';
        form.action = '/auth/login';
        passwordField.style.display = 'none';
        document.getElementById('password').removeAttribute('required');
        submitBtn.textContent = 'Continue with SSO';
        ssoToggle.textContent = 'Back to Password Login';
      } else {
        isSSO.value = 'false';
        form.action = form.dataset.passwordAction;
        passwordField.style.display = 'block';
        document.getElementById('password').setAttribute('required', 'true');
        submitBtn.textContent = 'Sign In';
        ssoToggle.textContent = 'Sign in with SSO';
      }
    }
  </script>
</body>
</html>
```

#### Substep 2.5: Update Backend Logic

The session cookie is signed with HMAC. Never trust user data from an unsigned cookie. Replace `yourmodule` in `main.go` with the module path from your `go.mod`.

The `/login` handler in `main.go` only renders the page, and it does so for any method. Your existing password handler must handle `POST /login` (or whatever action the form already uses): register it as `POST /login`, or branch on `r.Method` inside your current `/login` handler. `LoginHandler` accepts SSO posts only.

**`internal/auth/session.go`**

```go
// internal/auth/session.go
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type envelope struct {
	Data    json.RawMessage `json:"d"`
	Expires int64           `json:"e"`
}

func sign(name, payload string) string {
	mac := hmac.New(sha256.New, sessionKey)
	mac.Write([]byte(name + "." + payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// setSigned stores value in a cookie that the browser can read but cannot alter.
func setSigned(w http.ResponseWriter, r *http.Request, name string, value any, ttl time.Duration) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	body, err := json.Marshal(envelope{Data: data, Expires: time.Now().Add(ttl).Unix()})
	if err != nil {
		return err
	}
	payload := base64.RawURLEncoding.EncodeToString(body)
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    payload + "." + sign(name, payload),
		Path:     "/",
		HttpOnly: true,
		Secure:   r.TLS != nil || strings.HasPrefix(OAuth2Config.RedirectURL, "https://"),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(ttl.Seconds()),
	})
	return nil
}

// readSigned returns false if the cookie is missing, altered, or expired.
func readSigned(r *http.Request, name string, out any) bool {
	cookie, err := r.Cookie(name)
	if err != nil {
		return false
	}
	payload, mac, found := strings.Cut(cookie.Value, ".")
	if !found || !hmac.Equal([]byte(mac), []byte(sign(name, payload))) {
		return false
	}
	body, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return false
	}
	var env envelope
	if json.Unmarshal(body, &env) != nil || time.Now().Unix() > env.Expires {
		return false
	}
	return json.Unmarshal(env.Data, out) == nil
}

func clearCookie(w http.ResponseWriter, name string) {
	http.SetCookie(w, &http.Cookie{Name: name, Path: "/", MaxAge: -1})
}
```

**`internal/auth/handlers.go`**

```go
// internal/auth/handlers.go
package auth

import (
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

type loginChecks struct {
	State    string `json:"state"`
	Nonce    string `json:"nonce"`
	Verifier string `json:"verifier"`
}

// User holds the claims kept in the session.
type User struct {
	Subject string `json:"sub"`
	Email   string `json:"email,omitempty"`
	Name    string `json:"name,omitempty"`
}

// LoginHandler handles the login form submission.
func LoginHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if r.FormValue("is_sso") != "true" {
		// Password logins post to your existing handler, not to this one.
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}

	// GenerateVerifier returns 32 random bytes from crypto/rand, base64url encoded.
	checks := loginChecks{
		State:    oauth2.GenerateVerifier(),
		Nonce:    oauth2.GenerateVerifier(),
		Verifier: oauth2.GenerateVerifier(),
	}
	if err := setSigned(w, r, "oidc_checks", checks, 10*time.Minute); err != nil {
		http.Error(w, "Login failed", http.StatusInternalServerError)
		return
	}

	opts := []oauth2.AuthCodeOption{
		oidc.Nonce(checks.Nonce),
		oauth2.S256ChallengeOption(checks.Verifier),
	}
	if email := r.FormValue("email"); email != "" {
		opts = append(opts, oauth2.SetAuthURLParam("login_hint", email))
	}
	http.Redirect(w, r, OAuth2Config.AuthCodeURL(checks.State, opts...), http.StatusFound)
}

// CallbackHandler handles the OIDC callback.
func CallbackHandler(w http.ResponseWriter, r *http.Request) {
	var checks loginChecks
	if !readSigned(r, "oidc_checks", &checks) {
		http.Redirect(w, r, "/login?error=session_expired", http.StatusFound)
		return
	}
	clearCookie(w, "oidc_checks") // single use

	fail := func(reason string, err error) {
		log.Println("OIDC callback failed:", reason, err)
		http.Redirect(w, r, "/login?error=oidc_failed", http.StatusFound)
	}

	if r.URL.Query().Get("state") != checks.State {
		fail("state mismatch", nil)
		return
	}
	token, err := OAuth2Config.Exchange(r.Context(), r.URL.Query().Get("code"), oauth2.VerifierOption(checks.Verifier))
	if err != nil {
		fail("token exchange", err)
		return
	}
	rawIDToken, ok := token.Extra("id_token").(string)
	if !ok {
		fail("no id_token", nil)
		return
	}
	idToken, err := OIDCProvider.Verifier(&oidc.Config{ClientID: OAuth2Config.ClientID}).Verify(r.Context(), rawIDToken)
	if err != nil {
		fail("id_token verification", err)
		return
	}
	if idToken.Nonce != checks.Nonce {
		fail("nonce mismatch", nil)
		return
	}
	var user User
	if err := idToken.Claims(&user); err != nil {
		fail("claims", err)
		return
	}
	if err := setSigned(w, r, "user_session", user, time.Hour); err != nil {
		fail("session", err)
		return
	}
	http.Redirect(w, r, "/dashboard", http.StatusFound)
}

// DashboardHandler is an example of a protected route.
func DashboardHandler(w http.ResponseWriter, r *http.Request) {
	var user User
	if !readSigned(r, "user_session", &user) {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

// LogoutHandler ends the local session.
func LogoutHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	clearCookie(w, "user_session")
	http.Redirect(w, r, "/login", http.StatusSeeOther)
}
```

This sample keeps SSOJet's claims in its own session and signs no one in to a local account. If your app has local accounts, after the callback succeeds find the account by `sub` (a unique, nullable `ssojet_id` column). If none matches and an account with the same email exists, redirect to `/login?error=account_exists`. Never load or link a local account by the SSO `email` alone. Then set the same session value your password login sets.

**`main.go`**

```go
// main.go
package main

import (
	"html/template"
	"log"
	"net/http"
	"os"

	"yourmodule/internal/auth"
)

// Messages for the error codes the auth handlers send. Never echo the raw query value.
var loginErrors = map[string]string{
	"session_expired": "Your sign-in expired. Please try again.",
	"oidc_failed":     "SSO sign-in failed. Please try again.",
	"account_exists":  "An account with this email already exists. Sign in with your password.",
}

func main() {
	// Initialize OIDC
	if err := auth.InitOIDC(); err != nil {
		log.Fatal("Failed to initialize OIDC:", err)
	}

	// Routes
	http.HandleFunc("/login", func(w http.ResponseWriter, r *http.Request) {
		tmpl := template.Must(template.ParseFiles("templates/login.html"))
		data := map[string]string{"Error": loginErrors[r.URL.Query().Get("error")]}
		tmpl.Execute(w, data)
	})
	http.HandleFunc("/auth/login", auth.LoginHandler)
	http.HandleFunc("/auth/callback", auth.CallbackHandler)
	http.HandleFunc("/auth/logout", auth.LogoutHandler)
	http.HandleFunc("/dashboard", auth.DashboardHandler)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Println("Server running on http://localhost:" + port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
```

### Step 3: Test the Modified Connection

1. Start your application: `go run .`.
2. Navigate to your login page (e.g., `http://localhost:8080/login`).
3. Verify that the traditional login form (Email + Password) is visible by default.
4. Click **"Sign in with SSO"** and ensure:
   - The password field disappears.
   - The submit button changes to "Continue with SSO".
5. Enter a test email and submit.
   - You should be redirected to the SSOJet login page.
6. Authenticate with SSOJet.
   - You should be redirected back to `/auth/callback` and then to `/dashboard`.
7. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:8080/auth/callback?code=test&state=wrong` and confirm the app returns to the login page with `error=oidc_failed`.

## 3. Additional Considerations

- **Error Handling**: Enhance the callback handler with granular OIDC error parsing.
- **Styling**: Adapt the example HTML/CSS to match your application's design system.
- **Security**: The signed cookie holds readable claims. Use a server-side session store if claims are sensitive.
- **Environment Variables**: Use a library like `godotenv` for local development and proper secrets management in production.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use server-side logging to debug OIDC flow issues.
- **Library Documentation**: Refer to the [go-oidc documentation](https://github.com/coreos/go-oidc) and [oauth2 documentation](https://pkg.go.dev/golang.org/x/oauth2) for advanced configuration.
