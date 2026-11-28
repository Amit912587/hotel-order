(function () {
  "use strict";
  const api = window.PayDemoApi;
  const money = (value) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const message = (element, text, type) => { if (element) { element.textContent = text; element.className = `form-message ${type ? `is-${type}` : ""}`; } };
  const path = location.pathname.split("/").pop();

  if (path === "products.html") {
    api.requireSession();
    const grid = document.getElementById("product-grid");
    api.getProducts().then((items) => {
      grid.innerHTML = items.map((item) => `<article class="product-card"><div class="product-art">${escapeHtml(item.imageUrl || "✦")}</div><div class="product-card-body"><span class="eyebrow">DEMO ITEM</span><h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(item.description)}</p><div class="product-bottom"><strong>${money(item.price)}</strong><button class="button button-small" data-buy="${escapeHtml(item.productId)}">Buy Now <span aria-hidden="true">→</span></button></div></div></article>`).join("");
      grid.querySelectorAll("[data-buy]").forEach((button) => button.addEventListener("click", () => {
        const product = items.find((item) => item.productId === button.dataset.buy);
        sessionStorage.setItem("paydemo.selectedProduct", JSON.stringify(product));
        location.href = "checkout.html";
      }));
    }).catch((error) => { grid.innerHTML = `<div class="notice notice-error">${escapeHtml(error.message)}</div>`; });
  }

  if (path === "checkout.html") {
    api.requireSession();
    const product = JSON.parse(sessionStorage.getItem("paydemo.selectedProduct") || "null");
    if (!product) location.replace("products.html");
    else {
      document.getElementById("order-item").innerHTML = `<span class="order-art">${escapeHtml(product.imageUrl || "✦")}</span><span><strong>${escapeHtml(product.name)}</strong><small>Demo item · Qty 1</small></span>`;
      document.getElementById("order-price").textContent = money(product.price);
      document.getElementById("order-total").textContent = money(product.price);
    }
    const form = document.getElementById("payment-form");
    const submit = document.getElementById("pay-button");
    const notice = document.getElementById("checkout-message");
    document.querySelectorAll('[name="method"]').forEach((radio) => radio.addEventListener("change", () => {
      form.querySelectorAll("[data-fields]").forEach((group) => { group.hidden = group.dataset.fields !== radio.value; });
    }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const selectedMethod = document.querySelector('[name="method"]:checked');
      if (!selectedMethod) return message(notice, "Choose a payment method to continue.", "error");
      const method = selectedMethod.value;
      const values = new FormData(form);
      const details = {};
      if (method === "UPI") {
        const upiId = String(values.get("upiId") || "").trim();
        if (!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upiId)) return message(notice, "Enter a valid demo UPI ID, for example student@success.", "error");
        details.upiId = upiId;
      } else if (method === "CARD") {
        const cardNumber = String(values.get("cardNumber") || "").replace(/\D/g, "");
        const name = String(values.get("cardName") || "").trim();
        const expiry = String(values.get("expiry") || "").trim();
        const cvv = String(values.get("cvv") || "").trim();
        if (!luhnValid(cardNumber)) return message(notice, "Enter a valid card number. Use one of the demo test cards shown above.", "error");
        if (name.length < 2) return message(notice, "Enter the name shown on the demo card.", "error");
        if (!validExpiry(expiry)) return message(notice, "Enter a valid future expiry date in MM/YY format.", "error");
        if (!/^\d{3,4}$/.test(cvv)) return message(notice, "Enter a 3- or 4-digit demo CVV.", "error");
        details.cardNumber = cardNumber;
        details.cardName = name;
        details.expiry = expiry;
        details.cvv = cvv;
      } else {
        details.wallet = String(values.get("wallet") || "");
        if (!["Paytm", "PhonePe", "Amazon Pay"].includes(details.wallet)) return message(notice, "Choose a demo wallet to continue.", "error");
      }
      submit.disabled = true;
      submit.textContent = "Starting demo payment…";
      message(notice, "", "");
      sessionStorage.removeItem("paydemo.lastPayment");
      try {
        const txn = await api.createPayment({ productId: product.productId, method, amount: product.price, paymentDetails: details });
        sessionStorage.setItem("paydemo.lastPayment", JSON.stringify(txn));
        location.href = "processing.html";
      } catch (error) {
        message(notice, error.message, "error");
        submit.disabled = false;
        submit.textContent = "Continue to demo payment";
      }
    });
  }

  if (path === "processing.html") {
    api.requireSession();
    if (!sessionStorage.getItem("paydemo.lastPayment")) location.replace("products.html");
    else setTimeout(() => location.replace("result.html"), 1800);
  }

  if (path === "result.html") {
    api.requireSession();
    const txn = JSON.parse(sessionStorage.getItem("paydemo.lastPayment") || "null");
    if (!txn) location.replace("products.html");
    else if (txn.status === "ERROR") {
      document.getElementById("result-icon").textContent = "!";
      document.getElementById("result-icon").classList.add("result-failed");
      document.getElementById("result-title").textContent = "Payment could not be processed";
      document.getElementById("result-subtitle").textContent = txn.message || "Please try again.";
      document.getElementById("receipt-card").hidden = true;
    } else {
      const failed = txn.status === "FAILED";
      document.getElementById("result-icon").textContent = failed ? "×" : "✓";
      if (failed) document.getElementById("result-icon").classList.add("result-failed");
      document.getElementById("result-eyebrow").textContent = failed ? "DEMO PAYMENT FAILED" : "DEMO PAYMENT SUCCESSFUL";
      document.getElementById("result-title").textContent = failed ? "Payment failed" : "Payment complete";
      document.getElementById("result-subtitle").textContent = failed ? "This simulated payment was declined. No money was charged." : "Your simulated payment has been recorded.";
      const status = document.getElementById("result-status");
      status.textContent = txn.status;
      status.className = `pill ${failed ? "pill-failed" : "pill-success"}`;
      document.getElementById("receipt-amount").textContent = money(txn.amount);
      document.getElementById("receipt-product").textContent = txn.productName || txn.productId;
      document.getElementById("receipt-txn").textContent = txn.txnId;
      document.getElementById("receipt-method").textContent = txn.method === "CARD" ? `Card ending ${txn.last4 || "••••"}` : txn.method === "UPI" ? "UPI · Demo account" : `Wallet · ${txn.wallet || "Demo wallet"}`;
      document.getElementById("receipt-date").textContent = new Date(txn.createdAt).toLocaleString("en-IN");
      document.getElementById("receipt-state").textContent = txn.status;
    }
    document.getElementById("download-receipt").addEventListener("click", () => window.print());
  }

  if (path === "history.html") {
    api.requireSession();
    const body = document.getElementById("history-body");
    const filter = document.getElementById("status-filter");
    const search = document.getElementById("txn-search");
    let records = [];
    function render() {
      const matches = records.filter((txn) => (!filter.value || txn.status === filter.value) && txn.txnId.toLowerCase().includes(search.value.trim().toLowerCase()));
      body.innerHTML = matches.length ? matches.map((txn) => `<tr><td class="txn-cell">${escapeHtml(txn.txnId)}</td><td>${escapeHtml(txn.productName || txn.productId)}</td><td>${escapeHtml(new Date(txn.createdAt).toLocaleDateString("en-IN"))}</td><td>${escapeHtml(txn.method)}</td><td>${money(txn.amount)}</td><td><span class="pill ${txn.status === "SUCCESS" ? "pill-success" : "pill-failed"}">${escapeHtml(txn.status)}</span></td><td><a class="text-link" href="result.html" data-receipt="${escapeHtml(txn.txnId)}">Receipt</a></td></tr>`).join("") : '<tr><td colspan="7" class="table-empty">No matching demo transactions yet.</td></tr>';
      body.querySelectorAll("[data-receipt]").forEach((link) => link.addEventListener("click", (event) => {
        event.preventDefault();
        api.getPayment(link.dataset.receipt).then((txn) => {
          if (txn) { sessionStorage.setItem("paydemo.lastPayment", JSON.stringify(txn)); location.href = "result.html"; }
        }).catch((error) => message(document.getElementById("history-message"), error.message, "error"));
      }));
    }
    api.getHistory().then((items) => { records = items; render(); }).catch((error) => { body.innerHTML = `<tr><td colspan="7" class="table-empty">${escapeHtml(error.message)}</td></tr>`; });
    filter.addEventListener("change", render);
    search.addEventListener("input", render);
  }

  function luhnValid(number) {
    if (!/^\d{13,19}$/.test(number)) return false;
    let sum = 0;
    let doubleDigit = false;
    for (let i = number.length - 1; i >= 0; i--) {
      let digit = Number(number[i]);
      if (doubleDigit) { digit *= 2; if (digit > 9) digit -= 9; }
      sum += digit;
      doubleDigit = !doubleDigit;
    }
    return sum % 10 === 0;
  }
  function validExpiry(value) {
    const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(value);
    if (!match) return false;
    const expiry = new Date(2000 + Number(match[2]), Number(match[1]), 1);
    return expiry > new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  }
})();
