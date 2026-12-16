/**
 * Shared API client, session helpers, formatting utilities, and toast notifications.
 */
const CineAPI = (() => {
  const TOKEN_KEY = "cineverse_token";
  const USER_KEY = "cineverse_user";
  const HOLDER_KEY = "cineverse_holder_key";

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  function getHolderKey() {
    let key = localStorage.getItem(HOLDER_KEY);
    if (!key) {
      key = "guest_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(HOLDER_KEY, key);
    }
    return key;
  }

  async function request(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const token = getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const res = await fetch(url, { ...options, headers });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { detail: text };
    }

    if (!res.ok) {
      const msg = (data && data.detail) || `Request failed (${res.status})`;
      const err = new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const inrFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  function formatMoney(amount) {
    return inrFormatter.format(Number(amount || 0));
  }

  function formatShowtime(isoStr) {
    const dt = new Date(isoStr);
    return dt.toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatShortTime(isoStr) {
    const dt = new Date(isoStr);
    return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function formatDayLabel(isoStr) {
    const dt = new Date(isoStr);
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    if (dt.toDateString() === today.toDateString()) return "Today";
    if (dt.toDateString() === tomorrow.toDateString()) return "Tomorrow";
    return dt.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  }

  function showToast(message, type = "info") {
    let container = document.getElementById("toastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "toastContainer";
      container.className = "toast-container";
      document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3800);
  }

  function statusBadge(status) {
    const map = {
      confirmed: "badge-green",
      checked_in: "badge-sky",
      cancelled: "badge-red",
      now_showing: "badge-green",
      coming_soon: "badge-gold",
      scheduled: "badge-green",
      archived: "badge",
    };
    const label = String(status || "").replace(/_/g, " ");
    const cls = map[status] || "badge";
    return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
  }

  function confirmDialog({
    title = "Confirm Action",
    message = "Are you sure you want to continue?",
    details = "",
    confirmText = "Confirm",
    cancelText = "Cancel",
    danger = false,
  }) {
    return new Promise((resolve) => {
      let overlay = document.getElementById("cineConfirmModal");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "cineConfirmModal";
        overlay.className = "modal-backdrop confirm-backdrop";
        document.body.appendChild(overlay);
      }

      overlay.innerHTML = `
        <div class="modal modal-sm" role="alertdialog" aria-modal="true" aria-labelledby="cineConfirmTitle">
          <div class="modal-header">
            <div>
              <h2 id="cineConfirmTitle">${escapeHtml(title)}</h2>
            </div>
            <button type="button" class="modal-close" id="cineConfirmCloseBtn" aria-label="Close">✕</button>
          </div>
          <p style="color:var(--text);font-size:0.96rem;margin-bottom:${details ? "10px" : "20px"};">${escapeHtml(message)}</p>
          ${
            details
              ? `<div class="panel" style="padding:12px;margin-bottom:18px;font-size:0.86rem;color:var(--text-muted);">${details}</div>`
              : ""
          }
          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn" id="cineConfirmCancelBtn">${escapeHtml(cancelText)}</button>
            <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" id="cineConfirmOkBtn">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      const cleanup = (result) => {
        document.removeEventListener("keydown", onKeyDown);
        overlay.classList.remove("open");
        resolve(result);
      };

      const onKeyDown = (e) => {
        if (e.key === "Escape") cleanup(false);
      };

      document.addEventListener("keydown", onKeyDown);
      overlay.onclick = (e) => {
        if (e.target === overlay) cleanup(false);
      };
      document.getElementById("cineConfirmCloseBtn").onclick = () => cleanup(false);
      document.getElementById("cineConfirmCancelBtn").onclick = () => cleanup(false);
      document.getElementById("cineConfirmOkBtn").onclick = () => cleanup(true);

      overlay.classList.add("open");
    });
  }

  return {
    getToken,
    getUser,
    setSession,
    clearSession,
    getHolderKey,
    request,
    escapeHtml,
    formatMoney,
    formatShowtime,
    formatShortTime,
    formatDayLabel,
    showToast,
    statusBadge,
    confirmDialog,
  };
})();
