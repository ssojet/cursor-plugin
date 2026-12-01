# SSOJet OIDC for vanilla PHP

> **Load for:** intent integrate, framework php

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing PHP application using SSOJet as an OIDC identity provider.

## 1. Prerequisites

- An existing PHP 8.0+ application with a login page.
- Composer for dependency management.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required package: `jumbojett/openid-connect-php`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyPHPApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:8000/callback.php`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing PHP Project

#### Substep 2.1: Install Dependencies

```bash
composer require jumbojett/openid-connect-php:^1.0
```

#### Substep 2.2: Configure Environment

Create a `config.php` file:

```php
<?php
// config.php
return [
    'issuer_url'    => 'https://your-project.auth.ssojet.com/',
    'client_id'     => 'your_client_id',
    'client_secret' => 'your_client_secret',
    'redirect_uri'  => 'http://localhost:8000/callback.php',
];
```

#### Substep 2.3: Update Login Page/UI

Modify your login page (`login.php`). Keep your form's current `action` for password logins (put the same value in `data-password-action`), keep any hidden fields it already has, such as a CSRF token, and keep any PHP in the page that handles the password `POST`. The example assumes the form posts to `login.php` itself. The toggle sends the form to `auth.php` only in SSO mode, and disables the password input so the password is not sent there.

```html
<!-- login.php -->
<!DOCTYPE html>
<html>
<head><title>Sign In</title></head>
<body>
<div class="login-container">
    <h1>Sign In</h1>

    <?php if (isset($_GET['error'])): ?>
        <p style="color: red;">Authentication failed. Please try again.</p>
    <?php endif; ?>

    <!-- keep your existing password action -->
    <form id="loginForm" method="POST" action="login.php" data-password-action="login.php">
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

    <button type="button" id="ssoToggle" onclick="toggleSSO()">Sign in with SSO</button>
</div>
<script>
function toggleSSO() {
    const f = document.getElementById('isSSO');
    const p = document.getElementById('passwordField');
    const b = document.getElementById('submitBtn');
    const t = document.getElementById('ssoToggle');
    const form = document.getElementById('loginForm');
    const password = document.getElementById('password');
    if (f.value === 'false') {
        f.value = 'true'; p.style.display = 'none';
        form.action = 'auth.php';
        password.disabled = true; // disabled inputs are not submitted
        b.textContent = 'Continue with SSO';
        t.textContent = 'Back to Password Login';
    } else {
        f.value = 'false'; p.style.display = 'block';
        form.action = form.dataset.passwordAction;
        password.disabled = false;
        b.textContent = 'Sign In';
        t.textContent = 'Sign in with SSO';
    }
}
</script>
</body>
</html>
```

#### Substep 2.4: Update Backend Logic

Password logins keep posting to your existing handler. `auth.php` only starts SSO, and `callback.php` finishes it. Keep `display_errors` off in both files: version 1.x of the library raises deprecation notices on PHP 8.4+, and printing them stops the redirect.

**1. Auth Handler** (`auth.php`):

```php
<?php
// auth.php
ini_set('display_errors', '0'); // errors go to the log; printed notices would block the redirects
session_start();
require_once __DIR__ . '/vendor/autoload.php';

use Jumbojett\OpenIDConnectClient;

// Password logins post to your existing handler, not here.
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_POST['is_sso'] ?? '') !== 'true') {
    header('Location: /login.php');
    exit;
}

$config = require __DIR__ . '/config.php';
$email = $_POST['email'] ?? '';

try {
    $oidc = new OpenIDConnectClient(
        $config['issuer_url'],
        $config['client_id'],
        $config['client_secret']
    );
    $oidc->setRedirectURL($config['redirect_uri']);
    $oidc->addScope(['profile', 'email']); // the library adds openid
    $oidc->setCodeChallengeMethod('S256');
    if ($email !== '') {
        $oidc->addAuthParam(['login_hint' => $email]);
    }

    $oidc->authenticate();
    // The library stores state, nonce, and the PKCE verifier in the session, then redirects
} catch (Exception $e) {
    error_log('OIDC login failed: ' . $e->getMessage());
    header('Location: /login.php?error=sso_unavailable');
    exit;
}
```

**2. Callback Handler** (`callback.php`):

```php
<?php
// callback.php
ini_set('display_errors', '0'); // errors go to the log; printed notices would block the redirects
session_start();
require_once __DIR__ . '/vendor/autoload.php';

use Jumbojett\OpenIDConnectClient;

$config = require __DIR__ . '/config.php';

// A real callback carries code or error. Without them the library would start a new login.
if (!isset($_GET['code']) && !isset($_GET['error'])) {
    header('Location: /login.php');
    exit;
}

try {
    $oidc = new OpenIDConnectClient(
        $config['issuer_url'],
        $config['client_id'],
        $config['client_secret']
    );
    $oidc->setRedirectURL($config['redirect_uri']);
    $oidc->addScope(['profile', 'email']); // the library adds openid
    $oidc->setCodeChallengeMethod('S256');
    $oidc->authenticate();

    // Get user info
    $sub = $oidc->getVerifiedClaims('sub'); // from the validated id_token
    $name = $oidc->requestUserInfo('name');
    $email = $oidc->requestUserInfo('email');

    // New session ID after login prevents session fixation.
    session_regenerate_id(true);
    // Your app: Create a session for the user
    $_SESSION['user'] = [
        'sub'   => $sub,
        'name'  => $name,
        'email' => $email,
    ];

    header('Location: /dashboard.php');
    exit;
} catch (Throwable $e) {
    error_log('OIDC Callback Error: ' . $e->getMessage());
    header('Location: /login.php?error=oidc_failed');
    exit;
}
```

### Step 3: Test the Modified Connection

1. Start your application: `php -S localhost:8000`.
2. Navigate to `http://localhost:8000/login.php`.
3. Click **"Sign in with SSO"**, enter a test email, and submit.
4. You should be redirected to SSOJet, then back to `/dashboard.php`.
5. Sign out, then sign in with an email and password and confirm your existing password login still works.
6. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:8000/callback.php?code=test&state=wrong` and confirm you land on `login.php?error=oidc_failed`.

## 3. Additional Considerations

- **Security**: Store secrets outside the web root. Use HTTPS in production.
- **Session Management**: Use secure session configuration in `php.ini` (`session.cookie_httponly=1`, `session.cookie_samesite=Lax`, and `session.cookie_secure=1` over HTTPS). `dashboard.php` must redirect to `login.php` when `$_SESSION['user']` is not set.
- **Source Control**: Add `config.php` to `.gitignore`; it holds your client secret.
- **Styling**: Adapt the HTML to match your application's design system.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Library Documentation**: Refer to the [openid-connect-php documentation](https://github.com/jumbojett/OpenID-Connect-PHP).
