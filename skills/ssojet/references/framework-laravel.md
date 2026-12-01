# SSOJet OIDC for Laravel (Socialite)

> **Load for:** intent integrate, framework laravel

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Laravel application using SSOJet as an OIDC identity provider.

## 1. Prerequisites

- An existing Laravel 10+ application with a login page.
- PHP 8.1+ and Composer.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required package: `laravel/socialite`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyLaravelApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:8000/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Laravel Project

#### Substep 2.1: Install Dependencies

```bash
composer require laravel/socialite:^5.0
```

#### Substep 2.2: Configure Environment Variables

Add to your `.env` file:

```env
SSOJET_ISSUER_URL=https://your-project.auth.ssojet.com/
SSOJET_CLIENT_ID=your_client_id
SSOJET_CLIENT_SECRET=your_client_secret
SSOJET_REDIRECT_URI=http://localhost:8000/auth/callback
```

Add to `config/services.php`:

```php
'ssojet' => [
    'issuer_url' => env('SSOJET_ISSUER_URL'),
    'client_id' => env('SSOJET_CLIENT_ID'),
    'client_secret' => env('SSOJET_CLIENT_SECRET'),
    'redirect' => env('SSOJET_REDIRECT_URI'),
],
```

#### Substep 2.3: Create SSOJet Socialite Provider

```php
<?php
// app/Providers/SSOJetProvider.php
namespace App\Providers;

use Laravel\Socialite\Two\AbstractProvider;
use Laravel\Socialite\Two\User;

class SSOJetProvider extends AbstractProvider
{
    protected $scopes = ['openid', 'profile', 'email'];
    protected $scopeSeparator = ' ';
    protected $usesPKCE = true;

    private function issuer(): string
    {
        return rtrim(config('services.ssojet.issuer_url'), '/');
    }

    protected function getAuthUrl($state)
    {
        return $this->buildAuthUrlFromBase($this->issuer() . '/authorize', $state);
    }

    protected function getTokenUrl()
    {
        return $this->issuer() . '/oauth2/token';
    }

    protected function getUserByToken($token)
    {
        $response = $this->getHttpClient()->get(
            $this->issuer() . '/userinfo',
            ['headers' => ['Authorization' => 'Bearer ' . $token]]
        );
        return json_decode($response->getBody(), true);
    }

    protected function mapUserToObject(array $user)
    {
        return (new User())->setRaw($user)->map([
            'id' => $user['sub'] ?? null,
            'name' => $user['name'] ?? null,
            'email' => $user['email'] ?? null,
        ]);
    }
}
```

Register in `AppServiceProvider.php`:

```php
use Laravel\Socialite\Facades\Socialite;
use App\Providers\SSOJetProvider;

public function boot(): void
{
    Socialite::extend('ssojet', function ($app) {
        $config = $app['config']['services.ssojet'];
        return new SSOJetProvider($app['request'], $config['client_id'], $config['client_secret'], $config['redirect']);
    });
}
```

#### Substep 2.4: Update Login Page/UI

Modify `resources/views/auth/login.blade.php`. Keep your form's current `action` for password logins (put the same value in `data-password-action`) and keep `@csrf` and any other fields it already has. The toggle sends the form to `/auth/login` only in SSO mode, and disables the password input so the password is not sent there.

```html
<div class="login-container">
    <h1>Sign In</h1>
    @error('sso') <p style="color: red;">{{ $message }}</p> @enderror
    @if (request('error') === 'account_exists')
        <p style="color: red;">An account with this email already exists. Sign in with your password.</p>
    @endif
    <!-- keep your existing password action -->
    <form id="loginForm" method="POST" action="{{ route('login') }}"
          data-password-action="{{ route('login') }}" data-sso-action="{{ url('/auth/login') }}">
        @csrf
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
        form.action = form.dataset.ssoAction;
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
```

#### Substep 2.5: Update Backend Logic

Password logins keep posting to your existing route and controller (`POST /login`). The new routes only handle SSO: `POST /auth/login` starts it and `GET /auth/callback` finishes it.

Add the `ssojet_id` column with a migration:

```php
Schema::table('users', function (Blueprint $table) {
    $table->string('ssojet_id')->nullable()->unique();
});
```

To link an existing account, have its owner sign in with their password first, then store the `sub` claim on that account.

**SSO Controller** (`app/Http/Controllers/SSOController.php`):

```php
<?php
// app/Http/Controllers/SSOController.php
namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Laravel\Socialite\Facades\Socialite;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use App\Models\User;

class SSOController extends Controller
{
    public function login(Request $request)
    {
        // Password logins post to your existing handler, not here.
        if ($request->input('is_sso') !== 'true') {
            return redirect('/login');
        }

        $request->validate(['email' => 'required|email']);

        return Socialite::driver('ssojet')
            ->with(['login_hint' => $request->input('email')])
            ->redirect();
    }

    public function callback(Request $request)
    {
        try {
            $ssojetUser = Socialite::driver('ssojet')->user();

            // An empty ID would match every account that has no ssojet_id.
            if (! $ssojetUser->getId() || ! $ssojetUser->getEmail()) {
                throw new \RuntimeException('SSOJet did not return sub and email');
            }

            $user = User::where('ssojet_id', $ssojetUser->getId())->first();

            if (! $user) {
                // Never attach an SSO login to an existing account by email alone.
                if (User::where('email', $ssojetUser->getEmail())->exists()) {
                    return redirect('/login?error=account_exists');
                }
                $user = User::forceCreate([
                    'email' => $ssojetUser->getEmail(),
                    'name' => $ssojetUser->getName() ?? $ssojetUser->getEmail(),
                    'ssojet_id' => $ssojetUser->getId(),
                    'password' => Hash::make(Str::random(40)),
                ]);
            }

            Auth::login($user);
            $request->session()->regenerate();
            return redirect('/dashboard');
        } catch (\Exception $e) {
            \Log::error('OIDC callback failed: ' . get_class($e));
            return redirect('/login')->withErrors(['sso' => 'SSO authentication failed.']);
        }
    }
}
```

**Routes**: add these to `routes/web.php`. Keep your existing `/login` routes.

```php
use App\Http\Controllers\SSOController;

Route::post('/auth/login', [SSOController::class, 'login']);
Route::get('/auth/callback', [SSOController::class, 'callback']);
```

### Step 3: Test the Modified Connection

1. Start your application: `php artisan serve`.
2. Navigate to `http://localhost:8000/login`.
3. Click **"Sign in with SSO"**, enter a test email, and submit.
4. You should be redirected to SSOJet, then back to `/dashboard`.
5. Log out, then sign in with an email and password and confirm your existing password login still works.
6. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:8000/auth/callback?code=test&state=wrong` and confirm you return to `/login` with the message "SSO authentication failed."

## 3. Additional Considerations

- **Security**: Never commit `.env` to source control.
- **Database**: Run `php artisan migrate` after adding the `ssojet_id` migration from Substep 2.5.
- **Identity source**: Socialite is an OAuth 2.0 client and does not read the `id_token`. The user comes from `/userinfo`, requested server to server, and the flow is protected by `state` and PKCE.
- **Styling**: Adapt the Blade templates to match your design system.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Library Documentation**: Refer to the [Laravel Socialite documentation](https://laravel.com/docs/socialite).
