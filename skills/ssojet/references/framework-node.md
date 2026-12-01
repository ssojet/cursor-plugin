# SSOJet OIDC for Node.js / Express

> **Load for:** intent integrate, framework node

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Node.js Express application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing Node.js application with Express and a login page.
- Basic knowledge of Express.js routing and middleware.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required libraries: `openid-client`, `express-session`, `dotenv`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyNodeApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:3000/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Node.js Project

#### Substep 2.1: Install Dependencies

Run the following command to install the required libraries:

```bash
npm install openid-client@6 express-session dotenv
```

#### Substep 2.2: Configure Environment Variables

Create a `.env` file in the project root:

```env
SSOJET_ISSUER_URL=https://your-project.auth.ssojet.com/
SSOJET_CLIENT_ID=your_client_id
SSOJET_CLIENT_SECRET=your_client_secret
SSOJET_REDIRECT_URI=http://localhost:3000/auth/callback
SESSION_SECRET=a_strong_random_secret
PORT=3000
```

#### Substep 2.3: Configure OIDC Client

These files use ES modules: set `"type": "module"` in `package.json`. In a CommonJS project, keep your module style and load them with dynamic `import()`.

**`lib/oidc.js`**

```js
// lib/oidc.js
import * as client from 'openid-client';

const required = ['SSOJET_ISSUER_URL', 'SSOJET_CLIENT_ID', 'SSOJET_CLIENT_SECRET', 'SSOJET_REDIRECT_URI'];

let configPromise;

export function getConfig() {
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);

  configPromise ??= client
    .discovery(
      new URL(process.env.SSOJET_ISSUER_URL),
      process.env.SSOJET_CLIENT_ID,
      process.env.SSOJET_CLIENT_SECRET,
      undefined,
      { execute: [client.enableNonRepudiationChecks] }, // verify id_token signature against JWKS
    )
    .catch((error) => {
      configPromise = undefined; // retry on the next request
      throw error;
    });
  return configPromise;
}

export async function startLogin(loginHint) {
  const config = await getConfig();
  const checks = {
    codeVerifier: client.randomPKCECodeVerifier(),
    state: client.randomState(),
    nonce: client.randomNonce(),
  };
  const params = {
    redirect_uri: process.env.SSOJET_REDIRECT_URI,
    scope: 'openid profile email',
    state: checks.state,
    nonce: checks.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(checks.codeVerifier),
    code_challenge_method: 'S256',
  };
  if (loginHint) params.login_hint = loginHint;
  return { url: client.buildAuthorizationUrl(config, params).href, checks };
}

export async function finishLogin(search, checks) {
  const config = await getConfig();
  // Build from the registered redirect URI so proxies cannot change scheme or host.
  const callbackUrl = new URL(process.env.SSOJET_REDIRECT_URI);
  callbackUrl.search = search;
  const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: checks.codeVerifier,
    expectedState: checks.state,
    expectedNonce: checks.nonce,
    idTokenExpected: true,
  });
  return client.fetchUserInfo(config, tokens.access_token, tokens.claims().sub);
}
```

#### Substep 2.4: Update Login Page/UI

Modify your existing login page template (e.g., `views/login.ejs` or equivalent) to include the "Sign in with SSO" toggle. Keep your form's current `action` for password logins and put the same value in `data-password-action`. The toggle sends the form to `/auth/login` only in SSO mode.

```html
<!-- views/login.ejs -->
<div class="login-container">
  <h1>Sign In</h1>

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

    <input type="hidden" id="isSSO" name="isSSO" value="false" />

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
```

#### Substep 2.5: Update Backend Logic

Password logins keep posting to your existing handler (`POST /login` in the example form). `routes/auth.js` only handles SSO, at `POST /auth/login`. The `app.js` below defines just `GET /login`, so keep your password handler when you merge it. If SSO cannot start, the user returns to `/login?error=sso_unavailable`. Log out with a `POST` to `/auth/logout`. `app.js` renders `views/login.ejs`, so run `npm install ejs` if your project does not already use EJS.

**`routes/auth.js`**

```js
// routes/auth.js
import { Router } from 'express';
import { startLogin, finishLogin } from '../lib/oidc.js';

const router = Router();

router.post('/login', async (req, res, next) => {
  const { email, isSSO } = req.body;
  if (isSSO !== 'true') return next(); // not an SSO login; password logins post to your existing handler

  // Express 4 does not catch rejected promises, so handle errors here.
  try {
    const { url, checks } = await startLogin(email);
    req.session.oidc = checks;
    res.redirect(url);
  } catch (error) {
    console.error('OIDC login failed:', error.code ?? error.message);
    res.redirect('/login?error=sso_unavailable');
  }
});

router.get('/callback', async (req, res, next) => {
  const checks = req.session.oidc;
  delete req.session.oidc; // single use
  if (!checks) return res.redirect('/login?error=session_expired');

  let user;
  try {
    user = await finishLogin(new URL(req.originalUrl, 'http://localhost').search, checks);
  } catch (error) {
    console.error('OIDC callback failed:', error.code ?? error.message);
    return res.redirect('/login?error=oidc_failed');
  }

  // New session ID after login prevents session fixation.
  req.session.regenerate((error) => {
    if (error) return next(error);
    req.session.ssoUser = user;
    res.redirect('/dashboard');
  });
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
});

export default router;
```

This sample keeps SSOJet's claims in its own session and signs no one in to a local account. If your app has local accounts, after the callback succeeds find the account by `sub` (a unique, nullable `ssojet_id` column). If none matches and an account with the same email exists, redirect to `/login?error=account_exists`. Never load or link a local account by the SSO `email` alone. Then set the same session value your password login sets.

**`app.js`**

```js
// app.js
import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import authRoutes from './routes/auth.js';

if (!process.env.SESSION_SECRET) throw new Error('Missing environment variable: SESSION_SECRET');

const app = express();
const production = process.env.NODE_ENV === 'production';
if (production) app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: production, maxAge: 3600000 },
}));

app.get('/login', (req, res) => res.render('login'));
app.use('/auth', authRoutes);

app.get('/dashboard', (req, res) => {
  if (!req.session.ssoUser) return res.redirect('/login');
  res.json(req.session.ssoUser); // never interpolate claims into HTML unescaped
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
```

### Step 3: Test the Modified Connection

1. Start your application: `node app.js`.
2. Navigate to your login page (e.g., `http://localhost:3000/login`).
3. Verify that the traditional login form (Email + Password) is visible by default.
4. Click **"Sign in with SSO"** and ensure:
   - The password field disappears.
   - The submit button changes to "Continue with SSO".
5. Enter a test email and submit.
   - You should be redirected to the SSOJet login page.
6. Authenticate with SSOJet.
   - You should be redirected back to `/auth/callback` and then to `/dashboard`.
7. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:3000/auth/callback?code=test&state=wrong` and confirm the app returns to the login page with `error=oidc_failed`.

## 3. Additional Considerations

- **Error Handling**: Enhance the callback route to handle specific OIDC errors gracefully.
- **Styling**: Adapt the example HTML/CSS to match your application's design system.
- **Security**: Use `express-session` with a production-ready store (e.g., Redis, MongoDB) and set `NODE_ENV=production` so the session cookie is marked `secure`.
- **Environment Variables**: Never commit `.env` to source control. Use secrets management in production.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use server-side logging to debug OIDC flow issues.
- **Library Documentation**: Refer to the [openid-client documentation](https://github.com/panva/node-openid-client) for advanced configuration.
