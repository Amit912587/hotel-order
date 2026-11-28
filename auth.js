(function () {
  "use strict";
  const api = window.PayDemoApi;
  const configNotes = document.querySelectorAll("[data-config-notice]");
  configNotes.forEach((note) => {
    if (api.config.mockMode) {
      note.hidden = false;
      note.innerHTML = "Local demo is enabled. Registration codes are shown on screen; no email is sent.";
    } else if (!api.config.userPoolClientId) {
      note.hidden = false;
      note.textContent = "Configure userPoolId, userPoolClientId, and cognitoRegion in frontend/js/config.js before using AWS mode.";
    }
  });
  document.querySelectorAll("[data-logout]").forEach((button) => button.addEventListener("click", () => api.signOut()));

  const login = document.getElementById("login-form");
  if (login) login.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = login.querySelector("button");
    const message = document.querySelector(".form-message");
    button.disabled = true;
    button.textContent = "Signing in…";
    message.textContent = "";
    try {
      const values = new FormData(login);
      await api.signIn(values.get("email").trim().toLowerCase(), values.get("password"));
      location.href = "products.html";
    } catch (error) {
      message.textContent = error.message;
      message.className = "form-message is-error";
      button.disabled = false;
      button.textContent = "Sign in";
    }
  });

  const register = document.getElementById("register-form");
  if (register) {
    const verify = document.getElementById("verify-form");
    const message = document.querySelector(".form-message");
    let pendingEmail = "";
    register.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = register.querySelector("button");
      if (!register.reportValidity()) return;
      const values = new FormData(register);
      pendingEmail = values.get("email").trim().toLowerCase();
      button.disabled = true;
      button.textContent = "Creating account…";
      try {
        const result = await api.signUp(pendingEmail, values.get("password"));
        register.hidden = true;
        verify.hidden = false;
        message.textContent = api.config.mockMode ? `Mock verification code: ${result.CodeDeliveryDetails.Destination}` : `Verification code sent to ${pendingEmail}.`;
        message.className = "form-message is-success";
      } catch (error) {
        message.textContent = error.message;
        message.className = "form-message is-error";
        button.disabled = false;
        button.textContent = "Create account";
      }
    });
    verify.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = verify.querySelector("button");
      button.disabled = true;
      button.textContent = "Verifying…";
      try {
        const code = new FormData(verify).get("code").trim();
        await api.confirmSignUp(pendingEmail, code);
        message.textContent = "Email verified. You can now sign in.";
        message.className = "form-message is-success";
        setTimeout(() => { location.href = "login.html"; }, 900);
      } catch (error) {
        message.textContent = error.message;
        message.className = "form-message is-error";
        button.disabled = false;
        button.textContent = "Verify email";
      }
    });
  }
})();
