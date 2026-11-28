(function () {
  "use strict";
  const config = window.PAYDEMO_CONFIG;
  const productSeed = [
    { productId: "prod-coffee", name: "Coffee & Pastry", description: "A coffee and pastry for your next study break.", price: 199, imageUrl: "☕" },
    { productId: "prod-essentials", name: "Everyday Essentials Pack", description: "A handy collection of everyday essentials.", price: 499, imageUrl: "✦" },
    { productId: "prod-book", name: "Design Thinking Handbook", description: "A student-friendly guide to creative problem solving.", price: 349, imageUrl: "▤" },
    { productId: "prod-music", name: "One-Month Music Pass", description: "A fictional pass for your study soundtrack.", price: 129, imageUrl: "♫" },
    { productId: "prod-cinema", name: "Movie Night Bundle", description: "A pretend ticket and snack combo for two.", price: 599, imageUrl: "▶" },
    { productId: "prod-course", name: "Coding Mini-Course", description: "A short, fictional course on web fundamentals.", price: 799, imageUrl: "⌘" }
  ];

  function getToken() {
    return localStorage.getItem("paydemo.accessToken");
  }
  function requireSession() {
    if (!getToken()) {
      location.href = "login.html";
      throw new Error("Please sign in to continue.");
    }
  }
  function readTransactions() {
    return JSON.parse(localStorage.getItem("paydemo.transactions") || "[]");
  }
  function writeTransactions(records) {
    localStorage.setItem("paydemo.transactions", JSON.stringify(records));
  }
  function makeTxnId() {
    const date = new Date();
    const stamp = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("");
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => (n % 36).toString(36).toUpperCase()).join("");
    return `TXN${stamp}${suffix}`;
  }
  async function request(path, options) {
    if (config.mockMode) throw new Error("The cloud API is unavailable in local demo mode.");
    if (!config.apiBaseUrl) throw new Error("The API is not configured. Update apiBaseUrl in frontend/js/config.js.");
    const headers = Object.assign({ "Content-Type": "application/json" }, options && options.headers);
    const token = localStorage.getItem("paydemo.idToken") || getToken();
    if (token) headers.Authorization = token;
    const response = await fetch(`${config.apiBaseUrl}${path}`, Object.assign({}, options, { headers }));
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || body.error || `Request failed (${response.status}).`);
    return body;
  }

  window.PayDemoApi = {
    config,
    requireSession,
    async getProducts() {
      if (config.mockMode) return productSeed;
      const result = await request("/products");
      return result.products;
    },
    async createPayment(input) {
      if (!config.mockMode) {
        const result = await request("/payments", { method: "POST", body: JSON.stringify(input) });
        return result.transaction;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      const product = productSeed.find((item) => item.productId === input.productId);
      if (!product) throw new Error("That demo product could not be found.");
      const method = input.method;
      const details = input.paymentDetails || {};
      let success;
      if (method === "CARD" && details.cardNumber === "4111111111111111") success = true;
      else if (method === "CARD" && details.cardNumber === "4000000000000002") success = false;
      else if (method === "UPI" && details.upiId.toLowerCase().endsWith("@success")) success = true;
      else if (method === "UPI" && details.upiId.toLowerCase().endsWith("@fail")) success = false;
      else success = Math.random() < 0.85;
      const txn = {
        txnId: makeTxnId(), productId: product.productId, productName: product.name, amount: product.price,
        method, status: success ? "SUCCESS" : "FAILED", createdAt: new Date().toISOString(),
        ...(method === "CARD" ? { last4: details.cardNumber.slice(-4) } : {}),
        ...(method === "WALLET" ? { wallet: details.wallet } : {}),
      };
      const records = readTransactions();
      records.unshift(txn);
      writeTransactions(records);
      return txn;
    },
    async getHistory() {
      if (!config.mockMode) {
        const result = await request("/payments");
        return result.transactions;
      }
      return readTransactions();
    },
    async getPayment(txnId) {
      if (!config.mockMode) {
        const result = await request(`/payments/${encodeURIComponent(txnId)}`);
        return result.transaction;
      }
      return readTransactions().find((record) => record.txnId === txnId) || null;
    },
    async signUp(email, password) {
      if (!config.mockMode) {
        return requestCognito("SignUp", { ClientId: config.userPoolClientId, Username: email, Password: password, UserAttributes: [{ Name: "email", Value: email }] });
      }
      const users = JSON.parse(localStorage.getItem("paydemo.users") || "{}");
      if (users[email]) throw new Error("An account with this email already exists.");
      users[email] = { password, verified: false, code: String(Math.floor(100000 + Math.random() * 900000)) };
      localStorage.setItem("paydemo.users", JSON.stringify(users));
      return { CodeDeliveryDetails: { DeliveryMedium: "MOCK", Destination: users[email].code } };
    },
    async confirmSignUp(email, code) {
      if (!config.mockMode) {
        return requestCognito("ConfirmSignUp", { ClientId: config.userPoolClientId, Username: email, ConfirmationCode: code });
      }
      const users = JSON.parse(localStorage.getItem("paydemo.users") || "{}");
      if (!users[email] || users[email].code !== code) throw new Error("The verification code is incorrect or expired.");
      users[email].verified = true;
      delete users[email].code;
      localStorage.setItem("paydemo.users", JSON.stringify(users));
      return {};
    },
    async signIn(email, password) {
      if (!config.mockMode) {
        const result = await requestCognito("InitiateAuth", {
          AuthFlow: "USER_PASSWORD_AUTH", ClientId: config.userPoolClientId,
          AuthParameters: { USERNAME: email, PASSWORD: password }
        });
        const auth = result.AuthenticationResult;
        if (!auth || !auth.AccessToken) throw new Error("Sign-in did not return an access token.");
        localStorage.setItem("paydemo.accessToken", auth.AccessToken);
        localStorage.setItem("paydemo.idToken", auth.IdToken);
        return result;
      }
      const users = JSON.parse(localStorage.getItem("paydemo.users") || "{}");
      if (!users[email] || users[email].password !== password) throw new Error("Email or password is incorrect.");
      if (!users[email].verified) throw new Error("Please verify your email before signing in.");
      localStorage.setItem("paydemo.accessToken", `mock.${btoa(email)}.${Date.now()}`);
      localStorage.setItem("paydemo.mockEmail", email);
      return {};
    },
    signOut() {
      localStorage.removeItem("paydemo.accessToken");
      localStorage.removeItem("paydemo.idToken");
      localStorage.removeItem("paydemo.mockEmail");
      location.href = "index.html";
    }
  };

  async function requestCognito(action, payload) {
    if (!config.cognitoRegion || !config.userPoolClientId) throw new Error("Cognito is not configured. Update frontend/js/config.js.");
    const response = await fetch(`https://cognito-idp.${config.cognitoRegion}.amazonaws.com/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": `AWSCognitoIdentityProviderService.${action}` },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Cognito request failed.");
    return result;
  }
})();
