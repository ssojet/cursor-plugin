# SSOJet OIDC for Next.js (App Router)

> **Load for:** intent integrate, framework nextjs

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Next.js application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing Next.js application with a login page.
- Basic knowledge of Next.js and its common tools (e.g., App Router).
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required libraries: `openid-client` (standard for Node.js OIDC integration) and `jose` (signed cookies).

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MyNextjsApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:3000/api/auth/callback`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Next.js Project

#### Substep 2.1: Install Dependencies

Run the following command to install the required libraries:

```bash
npm install openid-client@6 jose
```

#### Substep 2.2: Configure OIDC

Create `.env.local` (never commit it):

```env
SSOJET_ISSUER_URL=https://your-project.auth.ssojet.com/
SSOJET_CLIENT_ID=your_client_id
SSOJET_CLIENT_SECRET=your_client_secret
SSOJET_REDIRECT_URI=http://localhost:3000/api/auth/callback
SESSION_SECRET=generate_at_least_32_random_characters
```

Generate the session secret with `openssl rand -base64 32`.

**`lib/oidc.ts`**

```ts
// lib/oidc.ts
import * as client from 'openid-client';

export type LoginChecks = { codeVerifier: string; state: string; nonce: string };

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

let configPromise: Promise<client.Configuration> | undefined;

export function getConfig() {
  configPromise ??= client
    .discovery(
      new URL(env('SSOJET_ISSUER_URL')),
      env('SSOJET_CLIENT_ID'),
      env('SSOJET_CLIENT_SECRET'),
      undefined,
      { execute: [client.enableNonRepudiationChecks] }, // verify id_token signature against JWKS
    )
    .catch((error) => {
      configPromise = undefined; // retry on the next request
      throw error;
    });
  return configPromise;
}

export async function startLogin(loginHint?: string | null) {
  const config = await getConfig();
  const checks: LoginChecks = {
    codeVerifier: client.randomPKCECodeVerifier(),
    state: client.randomState(),
    nonce: client.randomNonce(),
  };
  const params: Record<string, string> = {
    redirect_uri: env('SSOJET_REDIRECT_URI'),
    scope: 'openid profile email',
    state: checks.state,
    nonce: checks.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(checks.codeVerifier),
    code_challenge_method: 'S256',
  };
  if (loginHint) params.login_hint = loginHint;
  return { url: client.buildAuthorizationUrl(config, params), checks };
}

export async function finishLogin(search: string, checks: LoginChecks) {
  const config = await getConfig();
  // Build from the registered redirect URI so proxies cannot change scheme or host.
  const callbackUrl = new URL(env('SSOJET_REDIRECT_URI'));
  callbackUrl.search = search;
  const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: checks.codeVerifier,
    expectedState: checks.state,
    expectedNonce: checks.nonce,
    idTokenExpected: true,
  });
  return client.fetchUserInfo(config, tokens.access_token, tokens.claims()!.sub);
}
```

**`lib/session.ts`**

```ts
// lib/session.ts
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

type Purpose = 'oidc' | 'session';

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return new TextEncoder().encode(secret);
}

export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export function seal(data: JWTPayload, purpose: Purpose, ttlSeconds: number) {
  return new SignJWT(data)
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(purpose)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key());
}

export async function unseal<T>(token: string | undefined, purpose: Purpose): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { audience: purpose, algorithms: ['HS256'] });
    return payload as T;
  } catch {
    return null;
  }
}
```

#### Substep 2.3: Update Login Page/UI

Keep your existing login component (e.g., `app/login/page.tsx`) and its password submit logic. Add only the `isSSO` state, the "Sign in with SSO" toggle, the SSO branch in your submit handler, and hide the password field in SSO mode. The component below shows where each piece goes.

```tsx
'use client';

import { useState } from 'react';

export default function LoginPage() {
  const [isSSO, setIsSSO] = useState(false);
  const [email, setEmail] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    if (isSSO) {
      e.preventDefault();
      // Trigger SSO login by redirecting to our API route
      window.location.assign(`/api/auth/login?login_hint=${encodeURIComponent(email)}`);
      return;
    }
    // your existing password login code stays here unchanged
  };

  return (
    <div className="login-container">
      <h1>Sign In</h1>
      <form onSubmit={handleLogin} className="flex flex-col gap-4">
        <div>
          <label>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="border p-2 rounded"
          />
        </div>

        {!isSSO && (
          <div>
            <label>Password</label>
            <input type="password" required className="border p-2 rounded" />
          </div>
        )}

        <button type="submit" className="bg-blue-600 text-white p-2 rounded">
          {isSSO ? 'Continue with SSO' : 'Sign In'}
        </button>

        <button
          type="button"
          onClick={() => setIsSSO(!isSSO)}
          className="text-sm text-blue-500 underline"
        >
          {isSSO ? 'Back to Password Login' : 'Sign in with SSO'}
        </button>
      </form>
    </div>
  );
}
```

#### Substep 2.4: Update Backend Logic

If the project already has a session system (Auth.js, iron-session, a database session), create that session in the callback instead of the `session` cookie, and read and clear it in the dashboard and logout route. Keep `lib/session.ts`: the login and callback routes also use it for the short-lived `oidc_checks` cookie.

**`app/api/auth/login/route.ts`**

```ts
// app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { startLogin } from '@/lib/oidc';
import { cookieOptions, seal } from '@/lib/session';

export async function GET(request: NextRequest) {
  const { url, checks } = await startLogin(request.nextUrl.searchParams.get('login_hint'));
  const response = NextResponse.redirect(url);
  response.cookies.set('oidc_checks', await seal(checks, 'oidc', 600), cookieOptions(600));
  return response;
}
```

**`app/api/auth/callback/route.ts`**

```ts
// app/api/auth/callback/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { finishLogin, type LoginChecks } from '@/lib/oidc';
import { cookieOptions, seal, unseal } from '@/lib/session';

export async function GET(request: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, process.env.SSOJET_REDIRECT_URI));
  const checks = await unseal<LoginChecks>(request.cookies.get('oidc_checks')?.value, 'oidc');

  let response: NextResponse;
  if (!checks) {
    response = to('/login?error=session_expired');
  } else {
    try {
      const user = await finishLogin(request.nextUrl.search, checks);
      response = to('/dashboard');
      const claims = { sub: user.sub, email: user.email, name: user.name };
      response.cookies.set('session', await seal(claims, 'session', 3600), cookieOptions(3600));
    } catch (error) {
      console.error('OIDC callback failed:', error instanceof Error ? error.message : error);
      response = to('/login?error=oidc_failed');
    }
  }
  response.cookies.delete('oidc_checks'); // single use
  return response;
}
```

This sample keeps SSOJet's claims in its own session and signs no one in to a local account. If your app has local accounts, after the callback succeeds find the account by `sub` (a unique, nullable `ssojet_id` column). If none matches and an account with the same email exists, redirect to `/login?error=account_exists`. Never load or link a local account by the SSO `email` alone. Then set the same session value your password login sets.

**`app/api/auth/logout/route.ts`**

```ts
// app/api/auth/logout/route.ts
import { NextResponse } from 'next/server';

export async function POST() {
  // Build from the registered redirect URI so proxies cannot change scheme or host.
  const response = NextResponse.redirect(new URL('/login', process.env.SSOJET_REDIRECT_URI), 303);
  response.cookies.delete('session');
  return response;
}
```

**`app/dashboard/page.tsx`**

```tsx
// app/dashboard/page.tsx
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { unseal } from '@/lib/session';

export default async function Dashboard() {
  const user = await unseal<{ sub: string; email?: string; name?: string }>(
    (await cookies()).get('session')?.value,
    'session',
  );
  if (!user) redirect('/login');

  return (
    <main>
      <h1>Dashboard</h1>
      <p>Signed in as {user.email ?? user.sub}</p>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Log out</button>
      </form>
    </main>
  );
}
```

### Step 3: Test the Modified Connection

1. Start your application: `npm run dev`.
2. Navigate to your login page (e.g., `/login`).
3. Verify that the traditional login form (Email + Password) is visible by default.
4. Click **"Sign in with SSO"** and ensure:
   - The password field disappears.
   - The submit button changes to "Continue with SSO".
5. Enter a test email and submit.
   - You should be redirected to the SSOJet login page.
6. Authenticate with SSOJet.
   - You should be redirected back to `/api/auth/callback` and then to `/dashboard`.
7. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:3000/api/auth/callback?code=test&state=wrong` and confirm the app returns to the login page with `error=oidc_failed`.

## 3. Additional Considerations

- **Error Handling**: Enhance the callback route to handle specific OIDC errors gracefully.
- **Styling**: Adapt the example CSS classes to match your application's design system.
- **Security**: The signed session cookie holds readable claims. Use a server-side session store if claims are sensitive.
- **Environment Variables**: Store sensitive values like `SSOJET_CLIENT_SECRET` and `SSOJET_ISSUER_URL` in `.env.local` and access them via `process.env`.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use server-side logging to debug OIDC flow issues.
- **Library Documentation**: Refer to the [openid-client documentation](https://github.com/panva/node-openid-client) for advanced configuration.
