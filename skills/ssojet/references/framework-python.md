# SSOJet OIDC for Python / Flask

> **Load for:** intent integrate, framework python

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Python Flask application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing Python Flask application with a login page.
- Python 3.10+ installed.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required libraries: `authlib`, `flask`, `python-dotenv`, `requests`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyFlaskApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:5000/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Flask Project

#### Substep 2.1: Install Dependencies

Run the following command to install the required libraries:

```bash
pip install "authlib>=1,<2" "flask>=3,<4" "python-dotenv>=1,<2" "requests>=2,<3"
```

#### Substep 2.2: Configure Environment Variables

Create a `.env` file in the project root:

```env
SSOJET_ISSUER_URL=https://your-project.auth.ssojet.com/
SSOJET_CLIENT_ID=your_client_id
SSOJET_CLIENT_SECRET=your_client_secret
SSOJET_REDIRECT_URI=http://localhost:5000/auth/callback
FLASK_SECRET_KEY=generate_at_least_32_random_characters
```

Generate the secret with `python -c "import secrets; print(secrets.token_hex(32))"`. If your app already sets `SECRET_KEY`, keep it and use it as the value of `FLASK_SECRET_KEY`.

#### Substep 2.3: Configure OIDC Client

Create a dedicated utility file for OIDC configuration (e.g., `lib/oidc.py`):

```python
## lib/oidc.py
import os
from authlib.integrations.flask_client import OAuth

oauth = OAuth()

def init_oauth(app):
    """Initialize the OAuth registry with the SSOJet provider."""
    oauth.init_app(app)
    oauth.register(
        name='ssojet',
        client_id=os.environ['SSOJET_CLIENT_ID'],
        client_secret=os.environ['SSOJET_CLIENT_SECRET'],
        server_metadata_url=f"{os.environ['SSOJET_ISSUER_URL'].rstrip('/')}/.well-known/openid-configuration",
        client_kwargs={
            'scope': 'openid profile email',
            'code_challenge_method': 'S256',
        },
    )
```

#### Substep 2.4: Update Login Page/UI

Modify your existing login template (e.g., `templates/login.html`) to include the "Sign in with SSO" toggle. Keep your form's current `action` for password logins (put the same value in `data-password-action`), and keep any hidden fields it already has, such as a CSRF token. The toggle sends the form to `/auth/login` only in SSO mode, and disables the password input so the password is not sent there.

```html
<!-- templates/login.html -->
<!DOCTYPE html>
<html>
<head><title>Sign In</title></head>
<body>
  <div class="login-container">
    <h1>Sign In</h1>

    {% if sso_error %}
      <p style="color: red;">{{ sso_error }}</p>
    {% endif %}

    <!-- keep your existing password action -->
    <form id="loginForm" method="POST" action="/login" data-password-action="/login">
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
      const password = document.getElementById('password');

      if (isSSO.value === 'false') {
        isSSO.value = 'true';
        form.action = '/auth/login';
        passwordField.style.display = 'none';
        password.disabled = true; // disabled inputs are not submitted
        submitBtn.textContent = 'Continue with SSO';
        ssoToggle.textContent = 'Back to Password Login';
      } else {
        isSSO.value = 'false';
        form.action = form.dataset.passwordAction;
        passwordField.style.display = 'block';
        password.disabled = false;
        submitBtn.textContent = 'Sign In';
        ssoToggle.textContent = 'Sign in with SSO';
      }
    }
  </script>
</body>
</html>
```

#### Substep 2.5: Update Backend Logic

Password logins keep posting to your existing view (`POST /login` in the example form). The new routes only handle SSO: `POST /auth/login` starts it and `GET /auth/callback` finishes it.

SSO accounts are matched by `sub` only (the `ssojet_id` column). An existing password account with the same email is rejected with `account_exists`, never linked automatically. To link one, add a flow that its owner starts while signed in with their password: run the SSO login and, after all checks pass, save the verified `sub` in `ssojet_id` on the signed-in account.

**1. Account Store** (`lib/accounts.py`):

An in-memory placeholder so the sample runs on its own. If the app already stores users (it does if it has a password login), do not add this placeholder: implement these functions as queries on that table and put that table's IDs in the session. Use the placeholder only in an app with no user table; its IDs are not your users' IDs, so never write them to a session key or claim your password login reads.

```python
## lib/accounts.py
"""In-memory placeholder: accounts are lost on restart.

Replace with your user table, which needs a unique, nullable `ssojet_id` column.
"""
import itertools

_users = []
_ids = itertools.count(1)


def find_by_id(user_id):
    return next((u for u in _users if u['id'] == user_id), None)


def find_by_ssojet_id(sub):
    return next((u for u in _users if u['ssojet_id'] == sub), None)


def find_by_email(email):
    return next((u for u in _users if u['email'].lower() == email.lower()), None)


def create_sso_user(sub, email, name):
    user = {'id': next(_ids), 'email': email, 'name': name, 'ssojet_id': sub}
    _users.append(user)
    return user
```

**2. Main Application Setup** (`app.py`):

Merge this into your app. It defines only `GET /login`, so keep your password handler. If your app already has a `/login` view, do not add a second one: pass `sso_error` from the existing view instead. If your app already has `/dashboard` and logout views, keep them. Once the account functions query your own user table, sign the user in at the end of the callback the same way your password login does (the same session key, or `login_user(...)` with Flask-Login).

```python
## app.py
import os
from dotenv import load_dotenv
from flask import Flask, jsonify, redirect, session, render_template, request
from lib import accounts
from lib.oidc import oauth, init_oauth

load_dotenv()

app = Flask(__name__)
app.secret_key = os.environ['FLASK_SECRET_KEY']
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax')

## Initialize OAuth
init_oauth(app)

## Fixed messages only: the query parameter itself never reaches the page.
SSO_ERRORS = {
    'oidc_failed': 'SSO sign-in failed. Please try again.',
    'sso_unavailable': 'SSO sign-in failed. Please try again.',
    'account_exists': 'An account with this email already exists. Sign in with your password.',
}

@app.route('/login')
def login_page():
    sso_error = SSO_ERRORS.get(request.args.get('error'))
    return render_template('login.html', sso_error=sso_error)

@app.route('/auth/login', methods=['POST'])
def sso_login():
    if request.form.get('is_sso') != 'true':
        return redirect('/login')  # password logins post to your existing handler

    try:
        # Authlib generates, stores, and later verifies state, nonce, and the PKCE verifier.
        return oauth.ssojet.authorize_redirect(
            os.environ['SSOJET_REDIRECT_URI'],
            login_hint=request.form.get('email'),
        )
    except Exception as error:
        app.logger.warning('OIDC login failed: %s', type(error).__name__)
        return redirect('/login?error=sso_unavailable')

@app.route('/auth/callback')
def callback():
    try:
        token = oauth.ssojet.authorize_access_token()
        # Authlib sets 'userinfo' only after it validates the id_token and its nonce.
        claims = token.get('userinfo')
        if not claims:
            raise ValueError('token response has no id_token')
        profile = dict(claims)
        if not profile.get('email'):
            extra = oauth.ssojet.userinfo(token=token)
            if extra.get('sub') != claims['sub']:
                raise ValueError('userinfo sub does not match the id_token')
            profile['email'] = extra.get('email')
            profile.setdefault('name', extra.get('name'))
        sub, email = profile.get('sub'), profile.get('email')
        if not sub or not email:
            raise ValueError('sub or email missing')
    except Exception as error:
        app.logger.warning('OIDC callback failed: %s', type(error).__name__)
        return redirect('/login?error=oidc_failed')

    user = accounts.find_by_ssojet_id(sub)
    if user is None:
        # Never attach an SSO login to an existing account by email alone.
        if accounts.find_by_email(email):
            return redirect('/login?error=account_exists')
        user = accounts.create_sso_user(sub, email, profile.get('name') or email)

    session.clear()
    # With queries on your own user table, set what your password login sets.
    # Never write placeholder IDs to a session key your password login reads.
    session['user_id'] = user['id']
    return redirect('/dashboard')

@app.route('/dashboard')
def dashboard():
    user = accounts.find_by_id(session.get('user_id'))
    if not user:
        return redirect('/login')
    return jsonify(user)  # never interpolate user data into HTML unescaped

@app.route('/auth/logout', methods=['POST'])
def logout():
    session.clear()
    return redirect('/login')

if __name__ == '__main__':
    app.run(port=5000)
```

Log out with a form that sends a `POST` to `/auth/logout`. If your app uses Flask-WTF `CSRFProtect`, include its CSRF token in that form and in the login form.

### Step 3: Test the Modified Connection

1. Start your application: `python app.py`.
2. Navigate to your login page (e.g., `http://localhost:5000/login`).
3. Verify that the traditional login form (Email + Password) is visible by default.
4. Click **"Sign in with SSO"** and ensure:
   - The password field disappears.
   - The submit button changes to "Continue with SSO".
5. Enter a test email and submit.
   - You should be redirected to the SSOJet login page.
6. Authenticate with SSOJet.
   - You should be redirected back to `/auth/callback` and then to `/dashboard`.
7. Log out, then sign in with an email and password and confirm your existing password login still works.
8. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:5000/auth/callback?code=test&state=wrong` and confirm the app returns to the login page with `error=oidc_failed`.

## 3. Additional Considerations

- **Error Handling**: Enhance the callback route to handle specific OIDC errors gracefully.
- **Styling**: Adapt the example HTML/CSS to match your application's design system.
- **Security**: Use a production-grade session backend (e.g., Redis via `flask-session`), serve over HTTPS, set `SESSION_COOKIE_SECURE=True`, and never run with debug mode enabled in production.
- **Port 5000 on macOS**: AirPlay Receiver may already use it. If so, change the port in `app.py`, `SSOJET_REDIRECT_URI`, and the SSOJet dashboard together.
- **Environment Variables**: Never commit `.env` to source control. Use secrets management in production.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use server-side logging to debug OIDC flow issues.
- **Library Documentation**: Refer to the [Authlib documentation](https://docs.authlib.org/en/latest/) for advanced configuration.
