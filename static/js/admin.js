/**
 * CineVerse Udaipur — Simplified Admin Panel
 */
(() => {
  const {
    getUser,
    setSession,
    clearSession,
    request,
    escapeHtml,
    formatMoney,
    formatShowtime,
    showToast,
    statusBadge,
    confirmDialog,
  } = CineAPI;

  function toLocalDatetimeInputValue(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  const state = {
    tab: "movies",
    movies: [],
    screens: [],
    showtimes: [],
    bookings: [],
    bookingFilterStatus: "all",
    bookingSearch: "",
  };

  const loginGate = document.getElementById("adminLoginGate");
  const workspace = document.getElementById("adminWorkspace");
  const authStatus = document.getElementById("adminAuthStatus");
  const tabContent = document.getElementById("adminTabContent");
  const crudModal = document.getElementById("adminCrudModal");
  const crudTitle = document.getElementById("adminCrudTitle");
  const crudBody = document.getElementById("adminCrudBody");

  const POSTER_PRESETS = [
    ["Default CineVerse", "/static/posters/default.svg"],
    ["Mewar Rising", "/static/posters/mewar-rising.svg"],
    ["Solaris Horizon", "/static/posters/solaris-horizon.svg"],
    ["Monsoon over Pichola", "/static/posters/monsoon-pichola.svg"],
    ["The Velvet Cipher", "/static/posters/velvet-cipher.svg"],
    ["Apex Velocity", "/static/posters/apex-velocity.svg"],
    ["Echoes Beneath", "/static/posters/echoes-beneath.svg"],
  ];

  async function init() {
    bindStaticEvents();
    await verifyAdminSession();
  }

  function bindStaticEvents() {
    document.getElementById("fillDemoAdminBtn").addEventListener("click", () => {
      document.getElementById("adminEmail").value = "admin@cineverse.local";
      document.getElementById("adminPassword").value = "Admin@123";
    });

    document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("adminLoginError");
      errEl.textContent = "";
      try {
        const res = await request("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: document.getElementById("adminEmail").value,
            password: document.getElementById("adminPassword").value,
          }),
        });
        if (res.user.role !== "admin") {
          errEl.textContent = "This account does not have administrator privileges.";
          return;
        }
        setSession(res.access_token, res.user);
        showToast("Signed in to Admin Panel.", "success");
        await verifyAdminSession();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });

    document.querySelectorAll(".sidebar-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state.tab = btn.dataset.tab;
        document.querySelectorAll(".sidebar-btn").forEach((b) => b.classList.toggle("active", b === btn));
        await loadAndRenderCurrentTab();
      });
    });

    document.getElementById("closeAdminModalBtn").addEventListener("click", () => crudModal.classList.remove("open"));
    crudModal.addEventListener("click", (e) => {
      if (e.target === crudModal) crudModal.classList.remove("open");
    });
  }

  async function verifyAdminSession() {
    const user = getUser();
    if (!user || user.role !== "admin") {
      authStatus.innerHTML = "";
      workspace.style.display = "none";
      loginGate.style.display = "block";
      if (user && user.role !== "admin") {
        document.getElementById("adminGateNote").textContent =
          `Currently signed in as ${user.email} (${user.role}). Sign in with an admin account to continue.`;
      }
      return;
    }

    try {
      const me = await request("/api/auth/me");
      if (me.role !== "admin") throw new Error("Admin access required.");
      authStatus.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="badge badge-gold">${escapeHtml(me.name)}</span>
          <button class="btn btn-sm" id="adminLogoutBtn">Sign Out</button>
        </div>
      `;
      document.getElementById("adminLogoutBtn").addEventListener("click", () => {
        clearSession();
        verifyAdminSession();
      });

      loginGate.style.display = "none";
      workspace.style.display = "grid";
      await loadAndRenderCurrentTab();
    } catch {
      clearSession();
      verifyAdminSession();
    }
  }

  async function loadAndRenderCurrentTab() {
    try {
      if (state.tab === "movies") {
        state.movies = await request("/api/admin/movies");
        renderMoviesTab();
      } else if (state.tab === "showtimes") {
        [state.showtimes, state.movies, state.screens] = await Promise.all([
          request("/api/admin/showtimes"),
          request("/api/admin/movies"),
          request("/api/admin/screens"),
        ]);
        renderShowtimesTab();
      } else if (state.tab === "screens") {
        state.screens = await request("/api/admin/screens");
        renderScreensTab();
      } else if (state.tab === "bookings") {
        await loadBookingsTab();
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // --- 1. Movies CRUD ---
  function renderMoviesTab() {
    tabContent.innerHTML = `
      <div class="section-bar">
        <div>
          <h2 class="section-title">Movies</h2>
          <p class="movie-meta">Add, edit, or delete movies shown on CineVerse Udaipur.</p>
        </div>
        <button class="btn btn-primary" id="addMovieBtn">+ Add Movie</button>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Movie</th>
              <th>Genre &amp; Runtime</th>
              <th>Rating / Score</th>
              <th>Status</th>
              <th>Showtimes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.movies
              .map(
                (m) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:12px;">
                    <img src="${escapeHtml(m.poster_url)}" alt="" style="width:38px;height:56px;object-fit:cover;border-radius:6px;border:1px solid var(--border);" />
                    <div>
                      <strong>${escapeHtml(m.title)}</strong>
                      <div class="movie-meta">${escapeHtml(m.language)} • ${escapeHtml(m.release_date)}</div>
                    </div>
                  </div>
                </td>
                <td>${escapeHtml(m.genre)}<div class="movie-meta">${m.duration_mins} mins</div></td>
                <td><span class="badge">${escapeHtml(m.rating)}</span> <span class="badge badge-gold">★ ${Number(m.score).toFixed(1)}</span></td>
                <td>${statusBadge(m.status)}</td>
                <td>${m.showtimes_count}</td>
                <td>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm edit-movie-btn" data-id="${m.id}">Edit</button>
                    <button class="btn btn-danger btn-sm delete-movie-btn" data-id="${m.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addMovieBtn").addEventListener("click", () => openMovieForm());
    tabContent.querySelectorAll(".edit-movie-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const movie = state.movies.find((m) => m.id === Number(btn.dataset.id));
        if (movie) openMovieForm(movie);
      });
    });
    tabContent.querySelectorAll(".delete-movie-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.id);
        const movie = state.movies.find((m) => m.id === id);
        const ok = await confirmDialog({
          title: "Delete Movie?",
          message: `Delete "${movie ? movie.title : "this movie"}" and any unbooked showtimes?`,
          confirmText: "Delete Movie",
          cancelText: "Keep",
          danger: true,
        });
        if (!ok) return;
        try {
          await request(`/api/admin/movies/${id}`, { method: "DELETE" });
          showToast("Movie deleted.", "success");
          await loadAndRenderCurrentTab();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function openMovieForm(movie = null) {
    const isEdit = Boolean(movie);
    crudTitle.textContent = isEdit ? `Edit Movie: ${movie.title}` : "Add New Movie";
    const presetOptions = POSTER_PRESETS.map(
      ([label, url]) => `<option value="${url}" ${movie && movie.poster_url === url ? "selected" : ""}>${label}</option>`
    ).join("");

    crudBody.innerHTML = `
      <form id="movieForm">
        <div class="form-row">
          <div class="form-group">
            <label>Title</label>
            <input class="form-control" name="title" required value="${escapeHtml(movie ? movie.title : "")}" />
          </div>
          <div class="form-group">
            <label>Genre</label>
            <input class="form-control" name="genre" required placeholder="Action / Drama" value="${escapeHtml(movie ? movie.genre : "")}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Language</label>
            <input class="form-control" name="language" required value="${escapeHtml(movie ? movie.language : "Hindi")}" />
          </div>
          <div class="form-group">
            <label>Duration (mins)</label>
            <input class="form-control" type="number" name="duration_mins" min="30" max="400" required value="${movie ? movie.duration_mins : 130}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Rating</label>
            <select class="form-control" name="rating">
              ${["U", "UA 7+", "UA 13+", "UA 16+", "A"].map((r) => `<option value="${r}" ${movie && movie.rating === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Score (0 - 10)</label>
            <input class="form-control" type="number" step="0.1" min="0" max="10" name="score" value="${movie ? movie.score : 8.5}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Status</label>
            <select class="form-control" name="status">
              <option value="now_showing" ${!movie || movie.status === "now_showing" ? "selected" : ""}>Now Showing</option>
              <option value="coming_soon" ${movie && movie.status === "coming_soon" ? "selected" : ""}>Coming Soon</option>
              <option value="archived" ${movie && movie.status === "archived" ? "selected" : ""}>Archived</option>
            </select>
          </div>
          <div class="form-group">
            <label>Release Date</label>
            <input class="form-control" type="date" name="release_date" value="${escapeHtml(movie ? movie.release_date : "2026-12-16")}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Director</label>
            <input class="form-control" name="director" value="${escapeHtml(movie ? movie.director : "")}" />
          </div>
          <div class="form-group">
            <label>Cast</label>
            <input class="form-control" name="cast" value="${escapeHtml(movie ? movie.cast : "")}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Poster Artwork Preset</label>
            <select class="form-control" id="posterPresetSelect">${presetOptions}</select>
          </div>
          <div class="form-group">
            <label>Poster URL</label>
            <input class="form-control" name="poster_url" id="posterUrlInput" value="${escapeHtml(movie ? movie.poster_url : "/static/posters/default.svg")}" />
          </div>
        </div>
        <div class="form-group">
          <label>Synopsis</label>
          <textarea class="form-control" name="synopsis" rows="3" required minlength="10">${escapeHtml(movie ? movie.synopsis : "")}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn" id="cancelCrudBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Create Movie"}</button>
        </div>
      </form>
    `;

    document.getElementById("posterPresetSelect").addEventListener("change", (e) => {
      document.getElementById("posterUrlInput").value = e.target.value;
    });
    document.getElementById("cancelCrudBtn").addEventListener("click", () => crudModal.classList.remove("open"));
    document.getElementById("movieForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        title: fd.get("title"),
        genre: fd.get("genre"),
        language: fd.get("language"),
        duration_mins: Number(fd.get("duration_mins")),
        rating: fd.get("rating"),
        score: Number(fd.get("score")),
        status: fd.get("status"),
        release_date: fd.get("release_date"),
        director: fd.get("director"),
        cast: fd.get("cast"),
        poster_url: fd.get("poster_url"),
        synopsis: fd.get("synopsis"),
      };
      try {
        if (isEdit) {
          await request(`/api/admin/movies/${movie.id}`, { method: "PUT", body: JSON.stringify(payload) });
          showToast("Movie updated.", "success");
        } else {
          await request("/api/admin/movies", { method: "POST", body: JSON.stringify(payload) });
          showToast("Movie created.", "success");
        }
        crudModal.classList.remove("open");
        await loadAndRenderCurrentTab();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    crudModal.classList.add("open");
  }

  // --- 2. Showtimes CRUD ---
  function renderShowtimesTab() {
    tabContent.innerHTML = `
      <div class="section-bar">
        <div>
          <h2 class="section-title">Showtimes</h2>
          <p class="movie-meta">Schedule, edit, or delete shows across Udaipur screens.</p>
        </div>
        <button class="btn btn-primary" id="addShowtimeBtn">+ Add Showtime</button>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Movie</th>
              <th>Screen &amp; Format</th>
              <th>Start Time</th>
              <th>Pricing (Reg / VIP)</th>
              <th>Booked</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.showtimes
              .map(
                (st) => `
              <tr>
                <td><strong>${escapeHtml(st.movie_title)}</strong></td>
                <td>${escapeHtml(st.screen.theater_name)}<div class="movie-meta">${escapeHtml(st.screen.name)} • ${escapeHtml(st.screen.format)}</div></td>
                <td>${escapeHtml(formatShowtime(st.start_time))}</td>
                <td>${formatMoney(st.base_price)} / <strong style="color:var(--accent-bright);">${formatMoney(st.vip_price)}</strong></td>
                <td>${st.total_seats - st.available_seats} / ${st.total_seats}</td>
                <td>${statusBadge(st.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm edit-st-btn" data-id="${st.id}">Edit</button>
                    <button class="btn btn-danger btn-sm delete-st-btn" data-id="${st.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addShowtimeBtn").addEventListener("click", () => openShowtimeForm());
    tabContent.querySelectorAll(".edit-st-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = state.showtimes.find((x) => x.id === Number(btn.dataset.id));
        if (st) openShowtimeForm(st);
      });
    });
    tabContent.querySelectorAll(".delete-st-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await confirmDialog({
          title: "Delete Showtime?",
          message: "Are you sure you want to delete this scheduled showtime?",
          confirmText: "Delete Showtime",
          cancelText: "Keep",
          danger: true,
        });
        if (!ok) return;
        try {
          await request(`/api/admin/showtimes/${Number(btn.dataset.id)}`, { method: "DELETE" });
          showToast("Showtime deleted.", "success");
          await loadAndRenderCurrentTab();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function openShowtimeForm(st = null) {
    const isEdit = Boolean(st);
    crudTitle.textContent = isEdit ? "Edit Showtime" : "Add Showtime";
    const defaultDt = st
      ? String(st.start_time).slice(0, 16)
      : toLocalDatetimeInputValue(new Date(Date.now() + 3600 * 1000 * 4));

    crudBody.innerHTML = `
      <form id="showtimeForm">
        <div class="form-group">
          <label>Movie</label>
          <select class="form-control" name="movie_id" required>
            ${state.movies
              .map((m) => `<option value="${m.id}" ${st && st.movie_id === m.id ? "selected" : ""}>${escapeHtml(m.title)}</option>`)
              .join("")}
          </select>
        </div>
        <div class="form-group">
          <label>Screen / Hall</label>
          <select class="form-control" name="screen_id" required>
            ${state.screens
              .map(
                (s) =>
                  `<option value="${s.id}" ${st && st.screen_id === s.id ? "selected" : ""}>${escapeHtml(s.theater_name)} — ${escapeHtml(s.name)} (${escapeHtml(s.format)})</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Start Date &amp; Time</label>
            <input class="form-control" type="datetime-local" name="start_time" required value="${escapeHtml(defaultDt)}" />
          </div>
          <div class="form-group">
            <label>Status</label>
            <select class="form-control" name="status">
              <option value="scheduled" ${!st || st.status === "scheduled" ? "selected" : ""}>Scheduled</option>
              <option value="cancelled" ${st && st.status === "cancelled" ? "selected" : ""}>Cancelled</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Regular Seat Price (₹)</label>
            <input class="form-control" type="number" step="10" min="50" name="base_price" required value="${st ? st.base_price : 240}" />
          </div>
          <div class="form-group">
            <label>VIP Seat Price (₹)</label>
            <input class="form-control" type="number" step="10" min="50" name="vip_price" required value="${st ? st.vip_price : 420}" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn" id="cancelCrudBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Update Showtime" : "Create Showtime"}</button>
        </div>
      </form>
    `;

    document.getElementById("cancelCrudBtn").addEventListener("click", () => crudModal.classList.remove("open"));
    document.getElementById("showtimeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        movie_id: Number(fd.get("movie_id")),
        screen_id: Number(fd.get("screen_id")),
        start_time: fd.get("start_time"),
        status: fd.get("status"),
        base_price: Number(fd.get("base_price")),
        vip_price: Number(fd.get("vip_price")),
      };
      try {
        if (isEdit) {
          await request(`/api/admin/showtimes/${st.id}`, { method: "PUT", body: JSON.stringify(payload) });
          showToast("Showtime updated.", "success");
        } else {
          await request("/api/admin/showtimes", { method: "POST", body: JSON.stringify(payload) });
          showToast("Showtime created.", "success");
        }
        crudModal.classList.remove("open");
        await loadAndRenderCurrentTab();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    crudModal.classList.add("open");
  }

  // --- 3. Screens CRUD ---
  function renderScreensTab() {
    tabContent.innerHTML = `
      <div class="section-bar">
        <div>
          <h2 class="section-title">Screens &amp; Halls</h2>
          <p class="movie-meta">Manage Udaipur cinema halls, seating dimensions, and VIP rows.</p>
        </div>
        <button class="btn btn-primary" id="addScreenBtn">+ Add Screen</button>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Theater &amp; Screen</th>
              <th>Format</th>
              <th>Layout (Rows × Cols)</th>
              <th>VIP Rows</th>
              <th>Capacity</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.screens
              .map(
                (s) => `
              <tr>
                <td><strong>${escapeHtml(s.name)}</strong><div class="movie-meta">${escapeHtml(s.theater_name)}</div></td>
                <td><span class="badge badge-gold">${escapeHtml(s.format)}</span></td>
                <td>${s.rows} × ${s.cols} (aisle after col ${s.aisle_after_col})</td>
                <td>${escapeHtml(s.vip_rows || "None")}</td>
                <td>${s.rows * s.cols} seats</td>
                <td>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm edit-screen-btn" data-id="${s.id}">Edit</button>
                    <button class="btn btn-danger btn-sm delete-screen-btn" data-id="${s.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addScreenBtn").addEventListener("click", () => openScreenForm());
    tabContent.querySelectorAll(".edit-screen-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = state.screens.find((x) => x.id === Number(btn.dataset.id));
        if (s) openScreenForm(s);
      });
    });
    tabContent.querySelectorAll(".delete-screen-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await confirmDialog({
          title: "Delete Screen?",
          message: "Are you sure you want to remove this cinema screen?",
          confirmText: "Delete Screen",
          cancelText: "Keep",
          danger: true,
        });
        if (!ok) return;
        try {
          await request(`/api/admin/screens/${Number(btn.dataset.id)}`, { method: "DELETE" });
          showToast("Screen deleted.", "success");
          await loadAndRenderCurrentTab();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function openScreenForm(screen = null) {
    const isEdit = Boolean(screen);
    crudTitle.textContent = isEdit ? `Edit Screen: ${screen.name}` : "Add Screen / Hall";
    crudBody.innerHTML = `
      <form id="screenForm">
        <div class="form-row">
          <div class="form-group">
            <label>Theater Name</label>
            <input class="form-control" name="theater_name" required value="${escapeHtml(screen ? screen.theater_name : "PVR Celebration Mall, Bhuwana")}" />
          </div>
          <div class="form-group">
            <label>Screen Name</label>
            <input class="form-control" name="name" required value="${escapeHtml(screen ? screen.name : "")}" placeholder="Audi 4 (Laser)" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Format</label>
            <select class="form-control" name="format">
              ${["Standard 2D", "IMAX", "Dolby Atmos", "4DX Luxe"].map((f) => `<option value="${f}" ${screen && screen.format === f ? "selected" : ""}>${f}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>VIP Rows (comma-separated)</label>
            <input class="form-control" name="vip_rows" value="${escapeHtml(screen ? screen.vip_rows : "G,H")}" placeholder="G,H" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Rows (4–16)</label>
            <input class="form-control" type="number" min="4" max="16" name="rows" required value="${screen ? screen.rows : 8}" />
          </div>
          <div class="form-group">
            <label>Columns (6–20)</label>
            <input class="form-control" type="number" min="6" max="20" name="cols" required value="${screen ? screen.cols : 12}" />
          </div>
        </div>
        <div class="form-group">
          <label>Center Aisle After Column (0 for none)</label>
          <input class="form-control" type="number" min="0" max="19" name="aisle_after_col" required value="${screen ? screen.aisle_after_col : 6}" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn" id="cancelCrudBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Save Screen" : "Create Screen"}</button>
        </div>
      </form>
    `;

    document.getElementById("cancelCrudBtn").addEventListener("click", () => crudModal.classList.remove("open"));
    document.getElementById("screenForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        theater_name: fd.get("theater_name"),
        name: fd.get("name"),
        format: fd.get("format"),
        vip_rows: fd.get("vip_rows"),
        rows: Number(fd.get("rows")),
        cols: Number(fd.get("cols")),
        aisle_after_col: Number(fd.get("aisle_after_col")),
      };
      try {
        if (isEdit) {
          await request(`/api/admin/screens/${screen.id}`, { method: "PUT", body: JSON.stringify(payload) });
          showToast("Screen updated.", "success");
        } else {
          await request("/api/admin/screens", { method: "POST", body: JSON.stringify(payload) });
          showToast("Screen added.", "success");
        }
        crudModal.classList.remove("open");
        await loadAndRenderCurrentTab();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    crudModal.classList.add("open");
  }

  // --- 4. Bookings ---
  async function loadBookingsTab() {
    const params = new URLSearchParams();
    if (state.bookingFilterStatus !== "all") params.set("status", state.bookingFilterStatus);
    if (state.bookingSearch) params.set("q", state.bookingSearch);
    state.bookings = await request(`/api/admin/bookings?${params.toString()}`);
    renderBookingsTab();
  }

  function renderBookingsTab() {
    tabContent.innerHTML = `
      <div class="section-bar">
        <div>
          <h2 class="section-title">Bookings</h2>
          <p class="movie-meta">View booked tickets, check in guests, or cancel reservations.</p>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          <input class="form-control" style="width:240px;" id="adminBookingSearch" placeholder="Search ref, guest, movie..." value="${escapeHtml(state.bookingSearch)}" />
          <button class="btn btn-sm" id="searchBookingsBtn">Search</button>
        </div>
      </div>

      <div class="chip-row" style="margin-bottom:16px;">
        ${["all", "confirmed", "checked_in", "cancelled"]
          .map(
            (st) =>
              `<button class="chip booking-status-chip ${state.bookingFilterStatus === st ? "active" : ""}" data-status="${st}">${
                st === "all" ? "All Bookings" : st.replace("_", " ")
              }</button>`
          )
          .join("")}
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ref</th>
              <th>Guest</th>
              <th>Movie &amp; Showtime</th>
              <th>Seats</th>
              <th>Total</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.bookings.length === 0
                ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No matching bookings found.</td></tr>`
                : state.bookings
                    .map(
                      (b) => `
                <tr>
                  <td><strong>${escapeHtml(b.booking_ref)}</strong></td>
                  <td>${escapeHtml(b.user_name)}<div class="movie-meta">${escapeHtml(b.user_email)}</div></td>
                  <td>${escapeHtml(b.movie_title)}<div class="movie-meta">${escapeHtml(formatShowtime(b.start_time))}</div></td>
                  <td>${b.seats.map((s) => escapeHtml(s.seat_code)).join(", ")}</td>
                  <td>${formatMoney(b.total_amount)}</td>
                  <td>${statusBadge(b.status)}</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button class="btn btn-sm view-qr-btn" data-id="${b.id}">QR</button>
                      ${
                        b.status === "confirmed"
                          ? `<button class="btn btn-success btn-sm checkin-btn" data-id="${b.id}">Check In</button>`
                          : ""
                      }
                      ${
                        b.status !== "cancelled"
                          ? `<button class="btn btn-danger btn-sm cancel-admin-booking-btn" data-id="${b.id}">Cancel</button>`
                          : ""
                      }
                    </div>
                  </td>
                </tr>
              `
                    )
                    .join("")
            }
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("searchBookingsBtn").addEventListener("click", async () => {
      state.bookingSearch = document.getElementById("adminBookingSearch").value.trim();
      await loadBookingsTab();
    });
    document.getElementById("adminBookingSearch").addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        state.bookingSearch = e.target.value.trim();
        await loadBookingsTab();
      }
    });

    tabContent.querySelectorAll(".booking-status-chip").forEach((chip) => {
      chip.addEventListener("click", async () => {
        state.bookingFilterStatus = chip.dataset.status;
        await loadBookingsTab();
      });
    });

    tabContent.querySelectorAll(".view-qr-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const b = state.bookings.find((x) => x.id === Number(btn.dataset.id));
        if (!b) return;
        crudTitle.textContent = `Ticket Pass • ${b.booking_ref}`;
        crudBody.innerHTML = `
          <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;">
            <div class="ticket-qr-box"><img src="${b.qr_svg_data_uri}" alt="QR Code" /></div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <h3>${escapeHtml(b.movie_title)}</h3>
              <div class="movie-meta">${escapeHtml(b.theater_name)} • ${escapeHtml(b.screen_name)}</div>
              <div><strong>Guest:</strong> ${escapeHtml(b.user_name)} (${escapeHtml(b.user_email)})</div>
              <div><strong>Showtime:</strong> ${escapeHtml(formatShowtime(b.start_time))}</div>
              <div><strong>Seats:</strong> ${b.seats.map((s) => escapeHtml(s.seat_code)).join(", ")}</div>
              <div><strong>Status:</strong> ${statusBadge(b.status)}</div>
            </div>
          </div>
        `;
        crudModal.classList.add("open");
      });
    });

    tabContent.querySelectorAll(".checkin-btn").forEach((btn) => {
      btn.addEventListener("click", () => updateBookingStatus(Number(btn.dataset.id), "checked_in"));
    });

    tabContent.querySelectorAll(".cancel-admin-booking-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const booking = state.bookings.find((x) => x.id === Number(btn.dataset.id));
        const ok = await confirmDialog({
          title: "Cancel Guest Booking?",
          message: `Cancel booking ${booking ? booking.booking_ref : ""} and release seats back to inventory?`,
          confirmText: "Yes, Cancel Booking",
          cancelText: "Keep Booking",
          danger: true,
        });
        if (ok) {
          updateBookingStatus(Number(btn.dataset.id), "cancelled");
        }
      });
    });
  }

  async function updateBookingStatus(bookingId, nextStatus) {
    try {
      await request(`/api/admin/bookings/${bookingId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(`Booking marked as ${nextStatus.replace("_", " ")}.`, "success");
      await loadBookingsTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  init();
})();
