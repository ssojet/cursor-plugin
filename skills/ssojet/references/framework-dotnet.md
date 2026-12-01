# SSOJet OIDC for ASP.NET Core

> **Load for:** intent integrate, framework dotnet

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a .NET Core application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing ASP.NET Core 8+ application with a login page.
- Basic knowledge of ASP.NET Core MVC or Razor Pages.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required NuGet package: `Microsoft.AspNetCore.Authentication.OpenIdConnect`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyDotNetApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:5000/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing .NET Core Project

#### Substep 2.1: Install Dependencies

Run the following command to install the required NuGet package:

```bash
dotnet add package Microsoft.AspNetCore.Authentication.OpenIdConnect --version "8.*"
```

The package major version must match your target framework. Use `"8.*"` for `net8.0`, `"9.*"` for `net9.0`, and `"10.*"` for `net10.0`.

#### Substep 2.2: Configure Environment Variables

Add the following to `appsettings.json`:

```json
{
  "SSOJet": {
    "IssuerUrl": "https://your-project.auth.ssojet.com/",
    "ClientId": "your_client_id",
    "ClientSecret": "your_client_secret"
  }
}
```

#### Substep 2.3: Configure OIDC Middleware

Update your `Program.cs` (or `Startup.cs`) to register the OIDC authentication scheme. If your app already configures authentication, keep its setup (default schemes, cookie options, ASP.NET Core Identity) and only chain `.AddOpenIdConnect(...)` onto it; set `options.SignInScheme` to the cookie scheme that should hold the signed-in user. With ASP.NET Core Identity, sign in to `IdentityConstants.ExternalScheme`, leave out `OnTicketReceived`, and finish with your external-login handler, which must find the account by `sub` (`UserLoginInfo`) and never link one by email alone.

The redirect URI is built from the request host and `CallbackPath`, so register `http://localhost:5000/auth/callback` for local development.

SSO accounts are matched by `sub` only (the `ssojet_id` column). An existing password account with the same email is rejected with `account_exists`, never linked automatically. To link one, add a flow that its owner starts while signed in with their password: run the SSO login and, after all checks pass, save the verified `sub` in `ssojet_id` on the signed-in account.

The account lookup runs in `OnTicketReceived`, after every token check has passed. Do not create accounts in `OnTokenValidated`: in the code flow it runs before the `nonce` check. The store below is a placeholder so the sample runs on its own. If the app already stores users (it does if it has a password login), do not add this placeholder: implement these functions as queries on that table and put that table's IDs in the session. Use the placeholder only in an app with no user table; its IDs are not your users' IDs, so never write them to a session key or claim your password login reads.

```csharp
// Services/UserStore.cs
public record AppUser(string Id, string Email, string Name, string? SsojetId);

// In-memory placeholder: accounts are lost on restart. Replace it with your user table,
// which needs a unique, nullable ssojet_id column.
public class UserStore
{
    private readonly List<AppUser> _users = new();
    private readonly object _lock = new();

    public AppUser? FindBySsojetId(string sub)
    {
        lock (_lock) return _users.FirstOrDefault(u => u.SsojetId == sub);
    }

    public AppUser? FindByEmail(string email)
    {
        lock (_lock) return _users.FirstOrDefault(u => string.Equals(u.Email, email, StringComparison.OrdinalIgnoreCase));
    }

    public AppUser CreateSsoUser(string sub, string email, string name)
    {
        var user = new AppUser(Guid.NewGuid().ToString(), email, name, sub);
        lock (_lock) _users.Add(user);
        return user;
    }
}
```

```csharp
// Program.cs
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllersWithViews();
builder.Services.AddSingleton<UserStore>();

// The cookie scheme stays the default, so protected pages send users to your login page.
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
.AddCookie(options => options.LoginPath = "/login")
.AddOpenIdConnect(options =>
{
    var ssojetConfig = builder.Configuration.GetSection("SSOJet");

    options.Authority = ssojetConfig["IssuerUrl"];
    options.ClientId = ssojetConfig["ClientId"];
    options.ClientSecret = ssojetConfig["ClientSecret"];
    options.ResponseType = OpenIdConnectResponseType.Code;
    options.UsePkce = true;
    options.CallbackPath = "/auth/callback";
    // Receive the code in the query string, so the temporary cookies can stay SameSite=Lax.
    options.ResponseMode = OpenIdConnectResponseMode.Query;
    options.CorrelationCookie.SameSite = SameSiteMode.Lax;
    options.NonceCookie.SameSite = SameSiteMode.Lax;

    options.Scope.Clear();
    options.Scope.Add("openid");
    options.Scope.Add("profile");
    options.Scope.Add("email");

    options.SaveTokens = true;
    options.GetClaimsFromUserInfoEndpoint = true;
    options.MapInboundClaims = false; // keep the claim names "sub" and "email"

    options.Events = new OpenIdConnectEvents
    {
        OnRedirectToIdentityProvider = context =>
        {
            // Pass login_hint if available
            var loginHint = context.Properties.GetParameter<string>("login_hint");
            if (!string.IsNullOrEmpty(loginHint))
            {
                context.ProtocolMessage.LoginHint = loginHint;
            }
            return Task.CompletedTask;
        },
        OnRemoteFailure = context =>
        {
            context.HandleResponse();
            context.Response.Redirect("/login?error=oidc_failed");
            return Task.CompletedTask;
        },
        OnTicketReceived = context =>
        {
            var users = context.HttpContext.RequestServices.GetRequiredService<UserStore>();
            var sub = context.Principal?.FindFirst("sub")?.Value;
            var email = context.Principal?.FindFirst("email")?.Value;
            if (string.IsNullOrEmpty(sub) || string.IsNullOrEmpty(email))
            {
                return Reject(context, "oidc_failed");
            }

            var user = users.FindBySsojetId(sub);
            if (user is null)
            {
                // Never attach an SSO login to an existing account by email alone.
                if (users.FindByEmail(email) is not null)
                {
                    return Reject(context, "account_exists");
                }
                var name = context.Principal?.FindFirst("name")?.Value ?? email;
                user = users.CreateSsoUser(sub, email, name);
            }

            // The session holds the local account. With queries on your own user table, use the
            // claims your password login uses. Never put placeholder IDs in a claim it reads.
            context.Principal = new ClaimsPrincipal(new ClaimsIdentity(new[]
            {
                new Claim(ClaimTypes.NameIdentifier, user.Id),
                new Claim(ClaimTypes.Name, user.Name),
                new Claim(ClaimTypes.Email, user.Email),
            }, CookieAuthenticationDefaults.AuthenticationScheme));
            return Task.CompletedTask;
        }
    };
});

var app = builder.Build();

app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllerRoute(name: "default", pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();

// HandleResponse() stops the sign-in. In OnTicketReceived, context.Fail() would not.
static Task Reject(TicketReceivedContext context, string error)
{
    context.HandleResponse();
    context.Response.Redirect($"/login?error={error}");
    return Task.CompletedTask;
}
```

#### Substep 2.4: Update Login Page/UI

Modify your existing login view (e.g., `Views/Account/Login.cshtml`) to include the "Sign in with SSO" toggle. Keep your form's current `action` for password logins (put the same value in `data-password-action`) and keep any fields it already has. The example assumes the login page and password handler are at `/login`; if yours differ, change the form attributes, `LoginPath`, and the `/login` redirects to match. The toggle sends the form to `/auth/login` only in SSO mode, and disables the password input so the password is not sent there.

```html
<!-- Views/Account/Login.cshtml -->
@{
    ViewData["Title"] = "Sign In";
}

<div class="login-container">
    <h1>Sign In</h1>

    @if (ViewBag.Error != null)
    {
        <p style="color: red;">@ViewBag.Error</p>
    }

    <!-- keep your existing password action -->
    <form id="loginForm" method="post" action="/login" data-password-action="/login" asp-antiforgery="true">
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
```

#### Substep 2.5: Update Backend Logic

Add these actions to your `AccountController` (create it if you do not have one). Keep your existing password `POST /login` action unchanged: the new actions only show the page, start SSO, and log out.

```csharp
// Controllers/AccountController.cs
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Mvc;

public class AccountController : Controller
{
    // Your existing password action for POST /login stays in this controller.

    [HttpGet("/login")]
    public IActionResult Login(string? error = null)
    {
        if (!string.IsNullOrEmpty(error))
        {
            // Fixed messages only: never put the query value into the page.
            ViewBag.Error = error == "account_exists"
                ? "An account with this email already exists. Sign in with your password."
                : "SSO authentication failed. Please try again.";
        }
        return View();
    }

    [HttpPost("/auth/login")]
    [ValidateAntiForgeryToken]
    public IActionResult SsoLogin(string? email, string? isSSO)
    {
        if (isSSO != "true")
        {
            return Redirect("/login");
        }

        // Trigger SSO login with login_hint
        var properties = new AuthenticationProperties
        {
            RedirectUri = "/dashboard",
        };
        properties.SetParameter("login_hint", email);

        return Challenge(properties, OpenIdConnectDefaults.AuthenticationScheme);
    }

    [HttpPost("/auth/logout")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Redirect("/login");
    }
}
```

Log out with a form that has `method="post" action="/auth/logout" asp-antiforgery="true"`.

**Dashboard Controller** (`Controllers/DashboardController.cs`):

```csharp
// Controllers/DashboardController.cs
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[Authorize]
public class DashboardController : Controller
{
    public IActionResult Index()
    {
        var claims = User.Claims.Select(c => new { c.Type, c.Value });
        return Json(claims); // replace with your dashboard view
    }
}
```

### Step 3: Test the Modified Connection

1. Start your application: `dotnet run --urls http://localhost:5000`.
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

- **Error Handling**: Customize `OnRemoteFailure` and `OnAuthenticationFailed` events for granular error handling.
- **Styling**: Adapt the example HTML to match your application's design system (e.g., Bootstrap, MudBlazor).
- **Security**: Store `ClientSecret` using the .NET Secret Manager (`dotnet user-secrets`) or Azure Key Vault.
- **Environment Variables**: Use `appsettings.Development.json` for local overrides and never commit secrets to source control.
- **Local HTTP**: The temporary sign-in cookies are marked `Secure`. Chrome, Edge, and Firefox accept them on `http://localhost`; for Safari or any other host, use HTTPS.
- **Port 5000 on macOS**: AirPlay Receiver may already use it. If so, change the port in the run command and in the SSOJet dashboard together.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use ASP.NET Core logging (`ILogger`) to debug OIDC flow issues.
- **Library Documentation**: Refer to the [Microsoft OIDC documentation](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/oidc) for advanced configuration.
