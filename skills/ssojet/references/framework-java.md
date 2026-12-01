# SSOJet OIDC for Java Spring Boot

> **Load for:** intent integrate, framework java

This expert AI assistant guide walks you through integrating "Sign in with SSO" functionality into an existing login page in a Java Spring Boot application using SSOJet as an OIDC identity provider. The goal is to modify the existing login flow to add SSO support without disrupting the current traditional login functionality (e.g., email/password).

## 1. Prerequisites

- An existing Spring Boot 3.x or 4.x application with a login page.
- Java 17+ and Maven or Gradle.
- An active SSOJet account.
- [SSO Connection Setup Guide](https://ssojet.com/docs/en/enterprise-sso/integrations)
- Required dependency: `spring-boot-starter-oauth2-client`.

## 2. Implementation Steps

### Step 1: Create Application in SSOJet

1. Log in to the SSOJet Dashboard.
2. Navigate to **Applications**.
3. Create a new application (e.g., "MySpringApp", type **Regular Web App**).
4. Configure the callback URI (e.g., `http://localhost:8080/login/oauth2/code/ssojet`).
5. Retrieve **Client ID** and **Client Secret**.
6. Copy the **Issuer URL** from the **Advanced > Endpoints** section.

### Step 2: Modify the Existing Spring Boot Project

#### Substep 2.1: Add Dependencies

Add the following dependency to your `pom.xml`:

```xml
<!-- pom.xml -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-oauth2-client</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-thymeleaf</artifactId>
</dependency>
```

Spring Boot manages the versions. On Spring Boot 4, use `spring-boot-starter-security-oauth2-client` in place of `spring-boot-starter-oauth2-client`, which is deprecated there.

Or for Gradle (`build.gradle`):

```groovy
implementation 'org.springframework.boot:spring-boot-starter-oauth2-client'
implementation 'org.springframework.boot:spring-boot-starter-thymeleaf'
```

#### Substep 2.2: Configure OIDC Properties

Add the SSOJet OIDC configuration to `application.yml`:

```yaml
## src/main/resources/application.yml
spring:
  security:
    oauth2:
      client:
        registration:
          ssojet:
            client-id: ${SSOJET_CLIENT_ID}
            client-secret: ${SSOJET_CLIENT_SECRET}
            scope: openid, profile, email
            authorization-grant-type: authorization_code
            redirect-uri: "{baseUrl}/login/oauth2/code/ssojet"
        provider:
          ssojet:
            issuer-uri: https://your-project.auth.ssojet.com/
```

Set the `SSOJET_CLIENT_ID` and `SSOJET_CLIENT_SECRET` environment variables before starting the app. Replace the `issuer-uri` value with your Issuer URL, keeping the trailing slash.

#### Substep 2.3: Configure Security

Update your security configuration class (e.g., `SecurityConfig.java`). If you already have a `SecurityFilterChain`, keep its rules and `formLogin` settings, and add the resolver, the `/auth/sso` permit rule, and the `oauth2Login` block to it.

```java
// src/main/java/com/example/config/SecurityConfig.java
package com.example.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestCustomizers;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, ClientRegistrationRepository registrations) throws Exception {
        var resolver = new DefaultOAuth2AuthorizationRequestResolver(registrations, "/oauth2/authorization");
        resolver.setAuthorizationRequestCustomizer(OAuth2AuthorizationRequestCustomizers.withPkce());

        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/login", "/auth/sso", "/css/**", "/js/**").permitAll()
                .anyRequest().authenticated()
            )
            .formLogin(form -> form
                .loginPage("/login")
                .defaultSuccessUrl("/dashboard", true)
                .permitAll()
            )
            .oauth2Login(oauth2 -> oauth2
                .authorizationEndpoint(endpoint -> endpoint
                    .authorizationRequestResolver(new LoginHintResolver(resolver)))
                .loginPage("/login")
                .defaultSuccessUrl("/dashboard", true)
            )
            .logout(logout -> logout
                .logoutSuccessUrl("/login")
            );

        return http.build();
    }
}
```

Spring Security ignores extra query parameters on `/oauth2/authorization/ssojet`, so forward `login_hint` with a small resolver:

```java
// src/main/java/com/example/config/LoginHintResolver.java
package com.example.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.util.StringUtils;

public class LoginHintResolver implements OAuth2AuthorizationRequestResolver {

    private final OAuth2AuthorizationRequestResolver delegate;

    public LoginHintResolver(OAuth2AuthorizationRequestResolver delegate) {
        this.delegate = delegate;
    }

    @Override
    public OAuth2AuthorizationRequest resolve(HttpServletRequest request) {
        return addLoginHint(request, delegate.resolve(request));
    }

    @Override
    public OAuth2AuthorizationRequest resolve(HttpServletRequest request, String registrationId) {
        return addLoginHint(request, delegate.resolve(request, registrationId));
    }

    private OAuth2AuthorizationRequest addLoginHint(HttpServletRequest request, OAuth2AuthorizationRequest authorization) {
        if (authorization == null) {
            return null; // not an authorization request
        }
        String loginHint = request.getParameter("login_hint");
        if (!StringUtils.hasText(loginHint)) {
            return authorization;
        }
        OAuth2AuthorizationRequest withHint = OAuth2AuthorizationRequest.from(authorization)
            .additionalParameters(params -> params.put("login_hint", loginHint))
            .build();
        // Spring leaves "+" unencoded, which servers read as a space (real spaces become %20).
        return OAuth2AuthorizationRequest.from(withHint)
            .authorizationRequestUri(withHint.getAuthorizationRequestUri().replace("+", "%2B"))
            .build();
    }
}
```

#### Substep 2.4: Update Login Page/UI

Create or modify your login page template (e.g., `src/main/resources/templates/login.html`). Password logins keep posting to your existing route (`/login`, handled by `formLogin`). The toggle posts the form to `/auth/sso` only in SSO mode, and disables the password input so the password is not sent there. Both requests are `POST`, so the CSRF token that `th:action` adds stays in the request body.

```html
<!-- src/main/resources/templates/login.html -->
<!DOCTYPE html>
<html xmlns:th="http://www.thymeleaf.org">
<head><title>Sign In</title></head>
<body>
  <div class="login-container">
    <h1>Sign In</h1>

    <div th:if="${param.error}" style="color: red;">
      Authentication failed. Please try again.
    </div>

    <!-- keep your existing password action -->
    <form id="loginForm" th:action="@{/login}" method="post"
          th:attr="data-password-action=@{/login},data-sso-action=@{/auth/sso}">
      <div>
        <label for="username">Email</label>
        <input type="email" id="username" name="username" required />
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
        passwordField.style.display = 'none';
        password.disabled = true; // disabled inputs are not submitted
        submitBtn.textContent = 'Continue with SSO';
        ssoToggle.textContent = 'Back to Password Login';
        // Change form action to SSO initiation endpoint
        form.action = form.dataset.ssoAction;
      } else {
        isSSO.value = 'false';
        passwordField.style.display = 'block';
        password.disabled = false;
        submitBtn.textContent = 'Sign In';
        ssoToggle.textContent = 'Sign in with SSO';
        form.action = form.dataset.passwordAction;
      }
    }
  </script>
</body>
</html>
```

#### Substep 2.5: Update Backend Logic

Create the necessary controller to handle SSO initiation and the dashboard:

**1. Auth Controller** (`AuthController.java`):

```java
// src/main/java/com/example/controller/AuthController.java
package com.example.controller;

import org.springframework.stereotype.Controller;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

@Controller
public class AuthController {

    @GetMapping("/login")
    public String loginPage() {
        return "login";
    }

    @PostMapping("/auth/sso")
    public String ssoRedirect(@RequestParam(required = false) String username, RedirectAttributes redirect) {
        // Redirect to SSOJet's OAuth2 authorization with login_hint
        if (StringUtils.hasText(username)) {
            redirect.addAttribute("login_hint", username); // URL-encoded by Spring
        }
        return "redirect:/oauth2/authorization/ssojet";
    }
}
```

**2. Dashboard Controller** (`DashboardController.java`):

```java
// src/main/java/com/example/controller/DashboardController.java
package com.example.controller;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class DashboardController {

    @GetMapping("/dashboard")
    public String dashboard(@AuthenticationPrincipal OidcUser user, Model model) {
        if (user != null) {
            model.addAttribute("name", user.getFullName());
            model.addAttribute("email", user.getEmail());
            model.addAttribute("claims", user.getClaims());
        }
        return "dashboard";
    }
}
```

**3. Dashboard Template** (`src/main/resources/templates/dashboard.html`):

```html
<!DOCTYPE html>
<html xmlns:th="http://www.thymeleaf.org">
<head><title>Dashboard</title></head>
<body>
  <h1>Dashboard</h1>
  <p th:if="${name}">Welcome, <span th:text="${name}">User</span>!</p>
  <pre th:text="${claims}"></pre>
  <form th:action="@{/logout}" method="post">
    <button type="submit">Logout</button>
  </form>
</body>
</html>
```

This sample keeps SSOJet's claims in its own session and signs no one in to a local account. If your app has local accounts, after the callback succeeds find the account by `sub` (a unique, nullable `ssojet_id` column). If none matches and an account with the same email exists, redirect to `/login?error=account_exists`. Never load or link a local account by the SSO `email` alone. Then set the same session value your password login sets. Spring Security has already signed the SSO user in when your success handling runs, so before redirecting for `account_exists`, log that session out (invalidate the HTTP session and call `SecurityContextHolder.clearContext()`).

### Step 3: Test the Modified Connection

1. Start your application: `mvn spring-boot:run` or `./gradlew bootRun`.
2. Navigate to your login page (e.g., `http://localhost:8080/login`).
3. Verify that the traditional login form (Email + Password) is visible by default.
4. Click **"Sign in with SSO"** and ensure:
   - The password field disappears.
   - The submit button changes to "Continue with SSO".
5. Enter a test email and submit.
   - You should be redirected to the SSOJet login page.
6. Authenticate with SSOJet.
   - You should be redirected back to `/login/oauth2/code/ssojet` and then to `/dashboard`.
7. Log out, then sign in with an email and password and confirm your existing password login still works.
8. Start an SSO login and stop at the SSOJet sign-in page. In the same browser, open `http://localhost:8080/login/oauth2/code/ssojet?code=test&state=wrong` and confirm the app returns to `/login?error`.

## 3. Additional Considerations

- **Error Handling**: Customize `AuthenticationFailureHandler` for granular OIDC error handling.
- **Styling**: Adapt the Thymeleaf templates to match your application's design system (e.g., Bootstrap, Vaadin).
- **Security**: Keep the client secret in environment variables or a secrets manager (Spring Cloud Config, HashiCorp Vault), never in a committed `application.yml`.
- **Session Management**: Configure Spring Session with Redis for distributed session management.

## 4. Support

- **Contact SSOJet support**: Reach out if you have integration questions.
- **Check application logs**: Use Spring Boot logging (`application.yml`) to debug OIDC flow issues.
- **Library Documentation**: Refer to the [Spring Security OAuth2 documentation](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/index.html) for advanced configuration.
