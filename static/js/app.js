/**
 * CineVerse Customer Booking Frontend
 */
(() => {
  const {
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
  } = CineAPI;

  const state = {
    view: "now_showing", // now_showing | coming_soon | bookings
    genre: "all",
    search: "",
    movies: [],
    myBookings: [],
    recentConfirmedBooking: null,
    authMode: "login",
    pendingAfterAuth: null,
    booking: {
      step: 1,
      movie: null,
      selectedDay: "all",
      showtimeId: null,
      seatMap: null,
      selectedSeats: [],
      promoCode: "",
      quote: null,
      paymentMethod: "UPI (GPay / PhonePe)",
      confirmedBooking: null,
      holdSecondsLeft: 0,
      holdTimerId: null,
      holdSyncChain: Promise.resolve(),
    },
  };

  // --- DOM References ---
  const catalogView = document.getElementById("catalogView");
  const bookingsView = document.getElementById("bookingsView");
  const heroSection = document.getElementById("heroSection");
  const recentBookingBanner = document.getElementById("recentBookingBanner");
  const navMyBookings = document.getElementById("navMyBookings");
  const catalogHeading = document.getElementById("catalogHeading");
  const genreFilterRow = document.getElementById("genreFilterRow");
  const moviesGrid = document.getElementById("moviesGrid");
  const myBookingsContainer = document.getElementById("myBookingsContainer");
  const authArea = document.getElementById("authArea");
  const searchInput = document.getElementById("movieSearchInput");

  const bookingModal = document.getElementById("bookingModal");
  const bookingModalTitle = document.getElementById("bookingModalTitle");
  const bookingModalSubtitle = document.getElementById("bookingModalSubtitle");
  const bookingStepBody = document.getElementById("bookingStepBody");
  const bookingStepper = document.getElementById("bookingStepper");

  const ticketModal = document.getElementById("ticketModal");
  const ticketModalBody = document.getElementById("ticketModalBody");

  const authModal = document.getElementById("authModal");
  const authForm = document.getElementById("authForm");
  const authNameGroup = document.getElementById("authNameGroup");
  const authName = document.getElementById("authName");
  const authEmail = document.getElementById("authEmail");
  const authPassword = document.getElementById("authPassword");
  const authErrorMsg = document.getElementById("authErrorMsg");
  const authSubmitBtn = document.getElementById("authSubmitBtn");

  // --- Initialization ---
  async function init() {
    bindEvents();
    if (CineAPI.getToken()) {
      try {
        const me = await request("/api/auth/me");
        setSession(CineAPI.getToken(), me);
      } catch {
        clearSession();
      }
    }
    renderAuthHeader();
    await Promise.all([loadMovies(), refreshMyBookingsMenu()]);
    renderCatalog();
  }

  function bindEvents() {
    document.getElementById("navNowShowing").addEventListener("click", () => switchView("now_showing"));
    document.getElementById("navComingSoon").addEventListener("click", () => switchView("coming_soon"));
    document.getElementById("navMyBookings").addEventListener("click", () => switchView("bookings"));
    document.getElementById("backToMoviesBtn").addEventListener("click", () => switchView("now_showing"));

    let searchTimer = null;
    searchInput.addEventListener("input", (e) => {
      state.search = e.target.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        if (state.view === "bookings") {
          switchView("now_showing");
          return;
        }
        await loadMovies();
        renderCatalog();
      }, 220);
    });

    document.getElementById("closeBookingModalBtn").addEventListener("click", closeBookingModal);
    document.getElementById("closeTicketModalBtn").addEventListener("click", () => {
      ticketModal.classList.remove("open");
    });
    document.getElementById("closeAuthModalBtn").addEventListener("click", closeAuthModal);

    document.getElementById("authTabLogin").addEventListener("click", () => setAuthMode("login"));
    document.getElementById("authTabRegister").addEventListener("click", () => setAuthMode("register"));
    document.getElementById("demoCustomerBtn").addEventListener("click", () => {
      setAuthMode("login");
      authEmail.value = "aarav@cineverse.local";
      authPassword.value = "Movie@123";
    });

    authForm.addEventListener("submit", handleAuthSubmit);

    bookingModal.addEventListener("click", (e) => {
      if (e.target === bookingModal) closeBookingModal();
    });
    ticketModal.addEventListener("click", (e) => {
      if (e.target === ticketModal) ticketModal.classList.remove("open");
    });
    authModal.addEventListener("click", (e) => {
      if (e.target === authModal) closeAuthModal();
    });
  }

  // --- Auth Header & Modal ---
  function renderAuthHeader() {
    const user = getUser();
    if (!user) {
      authArea.innerHTML = `<button class="btn btn-primary btn-sm" id="openAuthBtn">Sign In</button>`;
      document.getElementById("openAuthBtn").addEventListener("click", () => openAuthModal());
      return;
    }
    const rolePill = user.role === "admin" ? `<span class="badge badge-gold">Admin</span>` : "";
    authArea.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="badge">${escapeHtml(user.name)}</span>
        ${rolePill}
        <button class="btn btn-sm" id="logoutBtn">Sign Out</button>
      </div>
    `;
    document.getElementById("logoutBtn").addEventListener("click", () => {
      clearSession();
      state.myBookings = [];
      state.recentConfirmedBooking = null;
      renderAuthHeader();
      updateMyBookingsNavPill();
      showToast("Signed out.", "info");
      if (state.view === "bookings") renderMyBookings();
      else renderCatalog();
    });
  }

  function updateMyBookingsNavPill() {
    const activeCount = state.myBookings.filter((b) => b.status !== "cancelled").length;
    if (getUser() && activeCount > 0) {
      navMyBookings.innerHTML = `My Bookings<span class="nav-count">${activeCount}</span>`;
    } else {
      navMyBookings.textContent = "My Bookings";
    }
  }

  async function refreshMyBookingsMenu() {
    if (!getUser()) {
      state.myBookings = [];
      updateMyBookingsNavPill();
      return;
    }
    try {
      state.myBookings = await request("/api/bookings/my");
    } catch {
      state.myBookings = [];
    }
    updateMyBookingsNavPill();
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    document.getElementById("authTabLogin").classList.toggle("active", mode === "login");
    document.getElementById("authTabRegister").classList.toggle("active", mode === "register");
    authNameGroup.style.display = mode === "register" ? "flex" : "none";
    authName.required = mode === "register";
    authSubmitBtn.textContent = mode === "login" ? "Sign In" : "Create Account";
    authErrorMsg.textContent = "";
  }

  function openAuthModal(hintText = "Sign in or create an account to book tickets.", pendingCallback = null) {
    state.pendingAfterAuth = pendingCallback;
    document.getElementById("authModalHint").textContent = hintText;
    setAuthMode("login");
    authModal.classList.add("open");
  }

  function closeAuthModal() {
    authModal.classList.remove("open");
    state.pendingAfterAuth = null;
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    authErrorMsg.textContent = "";
    authSubmitBtn.disabled = true;
    try {
      const endpoint = state.authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        state.authMode === "login"
          ? { email: authEmail.value, password: authPassword.value }
          : { name: authName.value, email: authEmail.value, password: authPassword.value };

      const res = await request(endpoint, { method: "POST", body: JSON.stringify(payload) });
      setSession(res.access_token, res.user);
      renderAuthHeader();
      await refreshMyBookingsMenu();
      const cb = state.pendingAfterAuth;
      closeAuthModal();
      showToast(`Welcome, ${res.user.name}!`, "success");
      if (cb) {
        await cb();
      } else if (state.view === "bookings") {
        await renderMyBookings();
      }
    } catch (err) {
      authErrorMsg.textContent = err.message;
    } finally {
      authSubmitBtn.disabled = false;
    }
  }

  // --- Views & Catalog ---
  async function switchView(nextView) {
    state.view = nextView;
    document.getElementById("navNowShowing").classList.toggle("active", nextView === "now_showing");
    document.getElementById("navComingSoon").classList.toggle("active", nextView === "coming_soon");
    document.getElementById("navMyBookings").classList.toggle("active", nextView === "bookings");

    if (nextView === "bookings") {
      catalogView.style.display = "none";
      bookingsView.style.display = "block";
      await renderMyBookings();
    } else {
      bookingsView.style.display = "none";
      catalogView.style.display = "block";
      await loadMovies();
      renderCatalog();
    }
  }

  async function loadMovies() {
    const params = new URLSearchParams();
    if (state.view === "now_showing" || state.view === "coming_soon") {
      params.set("status", state.view);
    }
    if (state.search) params.set("q", state.search);
    state.movies = await request(`/api/movies?${params.toString()}`);
  }

  function renderCatalog() {
    catalogHeading.textContent =
      state.view === "coming_soon" ? "Coming Soon to Udaipur" : "Now Showing in Udaipur";

    if (state.recentConfirmedBooking && state.view === "now_showing") {
      const b = state.recentConfirmedBooking;
      const seatsStr = b.seats.map((s) => escapeHtml(s.seat_code)).join(", ");
      recentBookingBanner.innerHTML = `
        <div class="booking-banner">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="badge badge-green">Booking Confirmed</span>
              <span class="badge badge-gold">${escapeHtml(b.booking_ref)}</span>
            </div>
            <strong>${escapeHtml(b.movie_title)}</strong>
            <span class="movie-meta"> • Seats: ${seatsStr} • ${escapeHtml(formatShowtime(b.start_time))} • ${formatMoney(b.total_amount)}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="btn btn-primary btn-sm" id="bannerViewQrBtn">View E-Ticket QR</button>
            <button type="button" class="btn btn-sm" id="bannerMyBookingsBtn">Open My Bookings</button>
            <button type="button" class="btn btn-sm" id="bannerDismissBtn" aria-label="Dismiss">✕</button>
          </div>
        </div>
      `;
      document.getElementById("bannerViewQrBtn").addEventListener("click", () => openTicketModal(b));
      document.getElementById("bannerMyBookingsBtn").addEventListener("click", () => switchView("bookings"));
      document.getElementById("bannerDismissBtn").addEventListener("click", () => {
        state.recentConfirmedBooking = null;
        renderCatalog();
      });
    } else {
      recentBookingBanner.innerHTML = "";
    }

    // Hero spotlight on Now Showing without active search
    if (state.view === "now_showing" && !state.search && state.movies.length > 0) {
      const featured = state.movies[0];
      heroSection.innerHTML = `
        <div class="hero">
          <div>
            <div class="hero-badge">★ Featured Premiere</div>
            <h1>${escapeHtml(featured.title)}</h1>
            <div class="hero-meta">
              <span class="badge badge-gold">★ ${Number(featured.score).toFixed(1)}</span>
              <span class="badge">${escapeHtml(featured.rating)}</span>
              <span class="badge">${featured.duration_mins} min</span>
              <span class="badge">${escapeHtml(featured.genre)}</span>
              <span class="badge">${escapeHtml(featured.language)}</span>
            </div>
            <p>${escapeHtml(featured.synopsis)}</p>
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
              <button class="btn btn-primary" id="heroBookBtn">Book Tickets Now</button>
              <div class="promo-callout">🎟️ Use code <strong>CINE20</strong> at checkout for 20% off</div>
            </div>
          </div>
          <img class="hero-poster" src="${escapeHtml(featured.poster_url)}" alt="${escapeHtml(featured.title)} poster" />
        </div>
      `;
      document.getElementById("heroBookBtn").addEventListener("click", () => openMovieBooking(featured.id));
    } else {
      heroSection.innerHTML = "";
    }

    // Build unique genre filter chips
    const genreTokens = new Set(["all"]);
    state.movies.forEach((m) => {
      m.genre.split("/").forEach((part) => {
        const clean = part.trim();
        if (clean) genreTokens.add(clean);
      });
    });

    if (!genreTokens.has(state.genre)) state.genre = "all";

    genreFilterRow.innerHTML = Array.from(genreTokens)
      .map(
        (g) =>
          `<button class="chip ${state.genre === g ? "active" : ""}" data-genre="${escapeHtml(g)}">${
            g === "all" ? "All Genres" : escapeHtml(g)
          }</button>`
      )
      .join("");

    genreFilterRow.querySelectorAll(".chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.genre = btn.dataset.genre;
        renderCatalog();
      });
    });

    const filtered =
      state.genre === "all"
        ? state.movies
        : state.movies.filter((m) => m.genre.toLowerCase().includes(state.genre.toLowerCase()));

    if (filtered.length === 0) {
      moviesGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching movies found</h3>
          <p class="movie-meta" style="margin-top:6px;">Try clearing your search or choosing a different genre.</p>
        </div>
      `;
      return;
    }

    moviesGrid.innerHTML = filtered
      .map(
        (m) => `
      <article class="movie-card" data-movie-id="${m.id}">
        <div class="movie-poster-wrap">
          <img src="${escapeHtml(m.poster_url)}" alt="${escapeHtml(m.title)}" loading="lazy" />
          <div class="movie-status-pill">${statusBadge(m.status)}</div>
          <div class="movie-score-pill">★ ${Number(m.score).toFixed(1)}</div>
        </div>
        <div class="movie-card-body">
          <h3 class="movie-title">${escapeHtml(m.title)}</h3>
          <div class="movie-meta">${escapeHtml(m.genre)} • ${m.duration_mins}m</div>
          <div class="movie-meta">${escapeHtml(m.rating)} • ${escapeHtml(m.language)}</div>
          <div class="movie-card-footer">
            <span class="badge">${
              m.showtimes_count > 0 ? `${m.showtimes_count} showtimes` : "Preview"
            }</span>
            <button class="btn btn-primary btn-sm">${
              m.showtimes_count > 0 ? "Select Showtime" : "Details"
            }</button>
          </div>
        </div>
      </article>
    `
      )
      .join("");

    moviesGrid.querySelectorAll(".movie-card").forEach((card) => {
      card.addEventListener("click", () => openMovieBooking(Number(card.dataset.movieId)));
    });
  }

  // --- Booking Flow ---
  async function openMovieBooking(movieId) {
    try {
      const movie = await request(`/api/movies/${movieId}`);
      resetBookingState(movie);
      bookingModal.classList.add("open");
      renderBookingStep();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function resetBookingState(movie) {
    stopHoldTimer();
    state.booking = {
      step: 1,
      movie,
      selectedDay: "all",
      showtimeId: null,
      seatMap: null,
      selectedSeats: [],
      promoCode: "",
      quote: null,
      paymentMethod: "UPI (GPay / PhonePe)",
      confirmedBooking: null,
      holdSecondsLeft: 0,
      holdTimerId: null,
      holdSyncChain: Promise.resolve(),
    };
  }

  async function closeBookingModal() {
    stopHoldTimer();
    const { showtimeId, step } = state.booking;
    if (showtimeId && step < 4) {
      try {
        await request(`/api/showtimes/${showtimeId}/hold/${encodeURIComponent(getHolderKey())}`, {
          method: "DELETE",
        });
      } catch {
        // Ignore cleanup errors on close
      }
    }
    bookingModal.classList.remove("open");
  }

  function updateStepper() {
    const step = state.booking.step;
    bookingStepper.querySelectorAll(".step-pill").forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.toggle("active", n === step);
      el.classList.toggle("done", n < step);
    });
  }

  function renderBookingStep() {
    updateStepper();
    const { step, movie } = state.booking;
    bookingModalTitle.textContent = movie ? movie.title : "Book Tickets";

    if (step === 1) renderStepShowtimes();
    else if (step === 2) renderStepSeatMap();
    else if (step === 3) renderStepCheckout();
    else if (step === 4) renderStepConfirmation();
  }

  function renderStepShowtimes() {
    const { movie, selectedDay } = state.booking;
    bookingModalSubtitle.textContent = `${movie.genre} • ${movie.duration_mins} mins • ${movie.rating}`;

    const showtimes = movie.showtimes || [];
    const daySet = new Set(["all"]);
    showtimes.forEach((st) => daySet.add(new Date(st.start_time).toDateString()));

    const filteredShowtimes =
      selectedDay === "all"
        ? showtimes
        : showtimes.filter((st) => new Date(st.start_time).toDateString() === selectedDay);

    const dayChipsHtml = Array.from(daySet)
      .map((dayKey) => {
        const label =
          dayKey === "all"
            ? "All Dates"
            : formatDayLabel(showtimes.find((s) => new Date(s.start_time).toDateString() === dayKey).start_time);
        return `<button class="chip ${selectedDay === dayKey ? "active" : ""}" data-day="${escapeHtml(dayKey)}">${escapeHtml(label)}</button>`;
      })
      .join("");

    const showtimesHtml =
      filteredShowtimes.length === 0
        ? `<div class="empty-state">
            <p>No upcoming showtimes are scheduled yet for this title.</p>
          </div>`
        : `<div class="showtime-grid">
            ${filteredShowtimes
              .map(
                (st) => `
              <button class="showtime-card" data-showtime-id="${st.id}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="showtime-time">${escapeHtml(formatShortTime(st.start_time))}</span>
                  <span class="badge badge-gold">${escapeHtml(st.screen.format)}</span>
                </div>
                <div class="showtime-venue">${escapeHtml(formatDayLabel(st.start_time))} • ${escapeHtml(st.screen.theater_name)}</div>
                <div class="showtime-venue">${escapeHtml(st.screen.name)}</div>
                <div class="showtime-price">
                  <span>From ${formatMoney(st.base_price)}</span>
                  <span style="color:#6ee7b7;">${st.available_seats}/${st.total_seats} left</span>
                </div>
              </button>
            `
              )
              .join("")}
          </div>`;

    bookingStepBody.innerHTML = `
      <div style="display:grid;grid-template-columns:160px 1fr;gap:20px;margin-bottom:22px;align-items:start;">
        <img src="${escapeHtml(movie.poster_url)}" alt="${escapeHtml(movie.title)}" style="width:100%;border-radius:12px;border:1px solid var(--border);" />
        <div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <span class="badge badge-gold">★ ${Number(movie.score).toFixed(1)}</span>
            <span class="badge">${escapeHtml(movie.language)}</span>
            <span class="badge">Release: ${escapeHtml(movie.release_date)}</span>
          </div>
          <p style="color:var(--text-muted);font-size:0.94rem;margin-bottom:10px;">${escapeHtml(movie.synopsis)}</p>
          ${movie.director ? `<p class="movie-meta"><strong>Director:</strong> ${escapeHtml(movie.director)}</p>` : ""}
          ${movie.cast ? `<p class="movie-meta"><strong>Cast:</strong> ${escapeHtml(movie.cast)}</p>` : ""}
        </div>
      </div>

      <div class="section-bar" style="margin-bottom:12px;">
        <h3>Select a Showtime</h3>
        <div class="chip-row" id="dayFilterRow">${dayChipsHtml}</div>
      </div>
      ${showtimesHtml}
    `;

    bookingStepBody.querySelectorAll("#dayFilterRow .chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.booking.selectedDay = btn.dataset.day;
        renderStepShowtimes();
      });
    });

    bookingStepBody.querySelectorAll(".showtime-card").forEach((card) => {
      card.addEventListener("click", () => selectShowtime(Number(card.dataset.showtimeId)));
    });
  }

  async function selectShowtime(showtimeId) {
    try {
      const seatMap = await request(
        `/api/showtimes/${showtimeId}/seats?holder_key=${encodeURIComponent(getHolderKey())}`
      );
      state.booking.showtimeId = showtimeId;
      state.booking.seatMap = seatMap;
      state.booking.selectedSeats = seatMap.seats
        .filter((s) => s.status === "held_by_me")
        .map((s) => s.seat_code);
      if (state.booking.selectedSeats.length > 0) startHoldTimer();
      state.booking.step = 2;
      renderBookingStep();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function startHoldTimer() {
    stopHoldTimer();
    state.booking.holdSecondsLeft = 300;
    state.booking.holdTimerId = setInterval(() => {
      state.booking.holdSecondsLeft -= 1;
      const badge = document.getElementById("holdTimerBadge");
      if (badge) {
        const mins = Math.floor(Math.max(0, state.booking.holdSecondsLeft) / 60);
        const secs = Math.max(0, state.booking.holdSecondsLeft) % 60;
        badge.textContent = `Hold active: ${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
      }
      if (state.booking.holdSecondsLeft <= 0) {
        stopHoldTimer();
        state.booking.selectedSeats = [];
        showToast("Seat hold expired. Please re-select seats.", "error");
        if (state.booking.showtimeId && state.booking.step < 4) {
          selectShowtime(state.booking.showtimeId);
        }
      }
    }, 1000);
  }

  function stopHoldTimer() {
    if (state.booking.holdTimerId) {
      clearInterval(state.booking.holdTimerId);
      state.booking.holdTimerId = null;
    }
  }

  function renderStepSeatMap() {
    const { seatMap, selectedSeats } = state.booking;
    const screenLabel = seatMap.screen.name.toLowerCase().includes(seatMap.screen.format.toLowerCase())
      ? seatMap.screen.name
      : `${seatMap.screen.name} (${seatMap.screen.format})`;
    bookingModalSubtitle.textContent = `${seatMap.screen.theater_name} • ${screenLabel} • ${formatShowtime(seatMap.start_time)}`;

    // Group seats into rows
    const rowMap = new Map();
    seatMap.seats.forEach((seat) => {
      if (!rowMap.has(seat.row_label)) rowMap.set(seat.row_label, []);
      rowMap.get(seat.row_label).push(seat);
    });

    const aisleCol = seatMap.screen.aisle_after_col || 0;
    const rowsHtml = Array.from(rowMap.entries())
      .map(([rowLabel, rowSeats]) => {
        const btns = rowSeats
          .map((seat) => {
            const isSelected = selectedSeats.includes(seat.seat_code);
            let cls = "seat-btn";
            let disabled = false;
            if (seat.status === "booked") {
              cls += " booked";
              disabled = true;
            } else if (seat.status === "held_by_other") {
              cls += " held";
              disabled = true;
            } else {
              if (seat.tier === "VIP") cls += " vip";
              if (isSelected) cls += " selected";
            }
            const aisleHtml = seat.col_number === aisleCol ? `<div class="aisle-gap"></div>` : "";
            return `
              <button
                type="button"
                class="${cls}"
                data-seat="${escapeHtml(seat.seat_code)}"
                title="${escapeHtml(seat.seat_code)} • ${seat.tier} • ${formatMoney(seat.price)}"
                ${disabled ? "disabled" : ""}
              >${seat.col_number}</button>${aisleHtml}
            `;
          })
          .join("");
        return `
          <div class="seat-row">
            <span class="row-label">${escapeHtml(rowLabel)}</span>
            ${btns}
            <span class="row-label">${escapeHtml(rowLabel)}</span>
          </div>
        `;
      })
      .join("");

    const selectedInfo = seatMap.seats.filter((s) => selectedSeats.includes(s.seat_code));
    const ticketTotal = selectedInfo.reduce((sum, s) => sum + s.price, 0);

    bookingStepBody.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
        <div class="chip-row">
          <span class="badge">Regular: ${formatMoney(seatMap.base_price)}</span>
          <span class="badge badge-gold">VIP Recliner: ${formatMoney(seatMap.vip_price)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          ${selectedSeats.length > 0 ? `<span class="badge badge-sky" id="holdTimerBadge">Hold active: 05:00</span>` : ""}
          <button type="button" class="btn btn-sm" id="refreshSeatsBtn">↻ Refresh Seats</button>
        </div>
      </div>

      <div class="cinema-hall">
        <div class="cinema-screen">
          <div class="screen-arc"></div>
          <div class="screen-label">Cinema Screen</div>
        </div>
        <div class="seat-rows">${rowsHtml}</div>
        <div class="seat-legend">
          <span class="legend-item"><span class="legend-swatch"></span> Regular</span>
          <span class="legend-item"><span class="legend-swatch" style="border-color:rgba(245,158,11,0.7);background:rgba(245,158,11,0.16);"></span> VIP</span>
          <span class="legend-item"><span class="legend-swatch" style="background:var(--accent);border-color:var(--accent-bright);"></span> Selected</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#1e2433;"></span> Booked</span>
          <span class="legend-item"><span class="legend-swatch" style="background:rgba(244,63,94,0.18);border:1px dashed rgba(244,63,94,0.6);"></span> Held</span>
        </div>
      </div>

      <div class="panel" style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;">
        <div>
          <div style="font-size:0.85rem;color:var(--text-muted);">
            Selected Seats (${selectedSeats.length}/10):
            <strong style="color:var(--text);">${
              selectedInfo.length
                ? selectedInfo.map((s) => `${escapeHtml(s.seat_code)} (${s.tier})`).join(", ")
                : "None"
            }</strong>
          </div>
          <div style="font-size:1.1rem;font-weight:800;margin-top:4px;">
            Tickets Subtotal: ${formatMoney(ticketTotal)}
          </div>
        </div>
        <div style="display:flex;gap:10px;">
          <button type="button" class="btn" id="backToShowtimesBtn">← Back</button>
          <button type="button" class="btn btn-primary" id="continueCheckoutBtn" ${
            selectedSeats.length === 0 ? "disabled" : ""
          }>Continue to Checkout →</button>
        </div>
      </div>
    `;

    bookingStepBody.querySelectorAll(".seat-btn:not(:disabled)").forEach((btn) => {
      btn.addEventListener("click", () => toggleSeat(btn.dataset.seat));
    });

    document.getElementById("refreshSeatsBtn").addEventListener("click", () => selectShowtime(seatMap.showtime_id));
    document.getElementById("backToShowtimesBtn").addEventListener("click", async () => {
      stopHoldTimer();
      try {
        await request(`/api/showtimes/${seatMap.showtime_id}/hold/${encodeURIComponent(getHolderKey())}`, {
          method: "DELETE",
        });
      } catch {}
      state.booking.selectedSeats = [];
      state.booking.step = 1;
      renderBookingStep();
    });
    document.getElementById("continueCheckoutBtn").addEventListener("click", proceedToCheckout);
  }

  function toggleSeat(seatCode) {
    const idx = state.booking.selectedSeats.indexOf(seatCode);
    if (idx >= 0) {
      state.booking.selectedSeats.splice(idx, 1);
    } else {
      if (state.booking.selectedSeats.length >= 10) {
        showToast("Maximum 10 seats per booking.", "error");
        return;
      }
      state.booking.selectedSeats.push(seatCode);
    }

    const seatsSnapshot = [...state.booking.selectedSeats];
    renderStepSeatMap();

    // Sync temporary hold sequentially so rapid clicks never race
    state.booking.holdSyncChain = state.booking.holdSyncChain.then(async () => {
      try {
        const updated = await request(`/api/showtimes/${state.booking.showtimeId}/hold`, {
          method: "POST",
          body: JSON.stringify({
            seat_codes: seatsSnapshot,
            holder_key: getHolderKey(),
          }),
        });
        state.booking.seatMap = updated;
        if (seatsSnapshot.length > 0) startHoldTimer();
        else stopHoldTimer();
      } catch (err) {
        showToast(err.message, "error");
        await selectShowtime(state.booking.showtimeId);
      }
    });
  }

  async function proceedToCheckout() {
    await state.booking.holdSyncChain;
    await refreshQuote();
    state.booking.step = 3;
    renderBookingStep();
  }

  async function refreshQuote() {
    const payload = {
      showtime_id: state.booking.showtimeId,
      seat_codes: state.booking.selectedSeats,
      promo_code: state.booking.promoCode || null,
    };
    state.booking.quote = await request("/api/bookings/quote", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  function renderStepCheckout() {
    const { seatMap, selectedSeats, promoCode, quote, paymentMethod } = state.booking;
    const selectedInfo = seatMap.seats.filter((s) => selectedSeats.includes(s.seat_code));

    bookingStepBody.innerHTML = `
      <div class="checkout-grid">
        <div style="display:flex;flex-direction:column;gap:16px;">
          <div class="panel">
            <h3 style="margin-bottom:10px;">🎟️ Promo Code</h3>
            <div style="display:flex;gap:8px;">
              <input class="form-control" id="promoInput" placeholder="Enter promo code (e.g. CINE20)" value="${escapeHtml(promoCode)}" />
              <button type="button" class="btn" id="applyPromoBtn">Apply</button>
            </div>
            <div class="chip-row" style="margin-top:10px;">
              <button type="button" class="chip promo-quick" data-code="CINE20">CINE20 (20% off)</button>
              <button type="button" class="chip promo-quick" data-code="UDAIPUR100">UDAIPUR100 (₹100 off)</button>
              <button type="button" class="chip promo-quick" data-code="VIPPASS">VIPPASS (15% off)</button>
            </div>
            ${
              quote && quote.promo_message
                ? `<div style="margin-top:8px;font-size:0.84rem;color:${
                    quote.promo_applied ? "#6ee7b7" : "#fda4af"
                  };">${escapeHtml(quote.promo_message)}</div>`
                : ""
            }
          </div>

          <div class="panel">
            <h3 style="margin-bottom:10px;">💳 Payment Method</h3>
            <div class="form-group" style="margin-bottom:0;">
              <label for="paymentMethodSelect">Demo Payment Method</label>
              <select class="form-control" id="paymentMethodSelect">
                <option value="UPI (GPay / PhonePe)" ${paymentMethod === "UPI (GPay / PhonePe)" ? "selected" : ""}>UPI (GPay / PhonePe / BHIM)</option>
                <option value="RuPay / Visa •••• 4242" ${paymentMethod === "RuPay / Visa •••• 4242" ? "selected" : ""}>RuPay / Visa •••• 4242</option>
                <option value="HDFC NetBanking" ${paymentMethod === "HDFC NetBanking" ? "selected" : ""}>HDFC NetBanking</option>
                <option value="Paytm Wallet" ${paymentMethod === "Paytm Wallet" ? "selected" : ""}>Paytm Wallet</option>
              </select>
            </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px;">
          <div class="panel">
            <h3 style="margin-bottom:12px;">Order Summary</h3>
            <div class="summary-line">
              <span>Seats (${selectedInfo.map((s) => escapeHtml(s.seat_code)).join(", ")})</span>
              <span>${formatMoney(quote ? quote.subtotal_tickets : 0)}</span>
            </div>
            <div class="summary-line">
              <span>Convenience Fee</span>
              <span>${formatMoney(quote ? quote.convenience_fee : 0)}</span>
            </div>
            ${
              quote && quote.discount_amount > 0
                ? `<div class="summary-line" style="color:#6ee7b7;">
                    <span>Promo (${escapeHtml(quote.promo_applied)})</span>
                    <span>-${formatMoney(quote.discount_amount)}</span>
                  </div>`
                : ""
            }
            <div class="summary-total">
              <span>Total</span>
              <span style="color:var(--accent-bright);">${formatMoney(quote ? quote.total_amount : 0)}</span>
            </div>

            <div style="display:flex;gap:10px;margin-top:18px;">
              <button type="button" class="btn" id="backToSeatsBtn">← Seats</button>
              <button type="button" class="btn btn-primary" style="flex:1;" id="confirmBookingBtn">
                ${getUser() ? "Confirm &amp; Pay" : "Sign In &amp; Confirm"}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("applyPromoBtn").addEventListener("click", async () => {
      state.booking.promoCode = document.getElementById("promoInput").value.trim().toUpperCase();
      await refreshQuote();
      renderStepCheckout();
    });

    bookingStepBody.querySelectorAll(".promo-quick").forEach((chip) => {
      chip.addEventListener("click", async () => {
        state.booking.promoCode = chip.dataset.code;
        await refreshQuote();
        renderStepCheckout();
      });
    });

    document.getElementById("paymentMethodSelect").addEventListener("change", (e) => {
      state.booking.paymentMethod = e.target.value;
    });

    document.getElementById("backToSeatsBtn").addEventListener("click", () => {
      state.booking.step = 2;
      renderBookingStep();
    });

    document.getElementById("confirmBookingBtn").addEventListener("click", handleConfirmBooking);
  }

  async function handleConfirmBooking() {
    if (!getUser()) {
      openAuthModal("Sign in or create an account to lock in your booking.", handleConfirmBooking);
      return;
    }

    const btn = document.getElementById("confirmBookingBtn");
    if (btn) btn.disabled = true;

    try {
      const created = await request("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          showtime_id: state.booking.showtimeId,
          seat_codes: state.booking.selectedSeats,
          promo_code: state.booking.promoCode || null,
          holder_key: getHolderKey(),
          payment_method: state.booking.paymentMethod,
        }),
      });
      stopHoldTimer();
      state.booking.confirmedBooking = created;
      state.recentConfirmedBooking = created;
      bookingModal.classList.remove("open");
      await Promise.all([loadMovies(), refreshMyBookingsMenu()]);
      await switchView("now_showing");
      showToast(`Booking ${created.booking_ref} confirmed! Check My Bookings in the menu.`, "success");
    } catch (err) {
      showToast(err.message, "error");
      if (err.status === 409) {
        await selectShowtime(state.booking.showtimeId);
      }
      if (btn) btn.disabled = false;
    }
  }

  function renderTicketPassHtml(booking) {
    const seatsStr = booking.seats.map((s) => `${escapeHtml(s.seat_code)} (${escapeHtml(s.seat_tier)})`).join(", ");

    return `
      <div class="ticket-pass">
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="badge badge-gold">${escapeHtml(booking.booking_ref)}</span>
            ${statusBadge(booking.status)}
            <span class="badge">${escapeHtml(booking.screen_format)}</span>
          </div>
          <h2 style="font-size:1.5rem;">${escapeHtml(booking.movie_title)}</h2>
          <p class="movie-meta">${escapeHtml(booking.theater_name)} • ${escapeHtml(booking.screen_name)}</p>
          <p style="font-weight:700;color:var(--accent-bright);">${escapeHtml(formatShowtime(booking.start_time))}</p>
          <div style="font-size:0.9rem;"><strong>Seats:</strong> ${seatsStr}</div>
          <div style="font-size:0.9rem;"><strong>Total Paid:</strong> ${formatMoney(booking.total_amount)} (${escapeHtml(booking.payment_method)})</div>
        </div>
        <div class="ticket-qr-box">
          <img src="${booking.qr_svg_data_uri}" alt="Ticket QR Code" />
          <div style="font-size:0.75rem;font-weight:700;margin-top:6px;">${escapeHtml(booking.booking_ref)}</div>
        </div>
      </div>
    `;
  }

  function openTicketModal(booking) {
    const canCancel = booking.status === "confirmed" && new Date(booking.start_time) > new Date();
    ticketModalBody.innerHTML = `
      ${renderTicketPassHtml(booking)}
      <div style="display:flex;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap;">
        <div>
          ${
            canCancel
              ? `<button type="button" class="btn btn-danger btn-sm" id="ticketModalCancelBtn">Cancel Ticket</button>`
              : ""
          }
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.print()">🖨️ Print Ticket</button>
      </div>
    `;
    const cancelBtn = document.getElementById("ticketModalCancelBtn");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => cancelBookingWithModal(booking));
    }
    ticketModal.classList.add("open");
  }

  async function cancelBookingWithModal(booking) {
    const seatsTxt = booking.seats.map((s) => escapeHtml(s.seat_code)).join(", ");
    const confirmed = await confirmDialog({
      title: "Cancel Movie Ticket?",
      message: `Are you sure you want to cancel booking ${booking.booking_ref}?`,
      details: `
        <div><strong>Movie:</strong> ${escapeHtml(booking.movie_title)}</div>
        <div><strong>Showtime:</strong> ${escapeHtml(formatShowtime(booking.start_time))}</div>
        <div><strong>Seats to release:</strong> ${seatsTxt}</div>
        <div><strong>Refund Amount:</strong> ${formatMoney(booking.total_amount)}</div>
      `,
      confirmText: "Yes, Cancel Ticket",
      cancelText: "Keep Ticket",
      danger: true,
    });
    if (!confirmed) return;

    try {
      await request(`/api/bookings/${encodeURIComponent(booking.booking_ref)}/cancel`, {
        method: "POST",
      });
      ticketModal.classList.remove("open");
      if (state.recentConfirmedBooking && state.recentConfirmedBooking.booking_ref === booking.booking_ref) {
        state.recentConfirmedBooking = null;
      }
      showToast(`Booking ${booking.booking_ref} cancelled and seats released.`, "success");
      await Promise.all([loadMovies(), refreshMyBookingsMenu()]);
      if (state.view === "bookings") {
        await renderMyBookings();
      } else {
        renderCatalog();
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // --- My Bookings View ---
  async function renderMyBookings() {
    const user = getUser();
    if (!user) {
      myBookingsContainer.innerHTML = `
        <div class="empty-state">
          <h3>Sign in to see your tickets</h3>
          <p class="movie-meta" style="margin:8px 0 16px;">Your digital passes, QR codes, and booking history live here.</p>
          <button class="btn btn-primary" id="bookingsSignInBtn">Sign In / Register</button>
        </div>
      `;
      document.getElementById("bookingsSignInBtn").addEventListener("click", () => openAuthModal());
      return;
    }

    try {
      const list = await request("/api/bookings/my");
      state.myBookings = list;
      updateMyBookingsNavPill();
      if (list.length === 0) {
        myBookingsContainer.innerHTML = `
          <div class="empty-state">
            <h3>No bookings yet</h3>
            <p class="movie-meta" style="margin:8px 0 16px;">Pick a movie from Now Showing to reserve your seats.</p>
            <button class="btn btn-primary" id="emptyBrowseBtn">Browse Movies</button>
          </div>
        `;
        document.getElementById("emptyBrowseBtn").addEventListener("click", () => switchView("now_showing"));
        return;
      }

      myBookingsContainer.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:14px;">
          ${list
            .map((b) => {
              const seatsTxt = b.seats.map((s) => escapeHtml(s.seat_code)).join(", ");
              const canCancel = b.status === "confirmed" && new Date(b.start_time) > new Date();
              return `
              <div class="panel" style="display:grid;grid-template-columns:72px 1fr auto;gap:16px;align-items:center;">
                <img src="${escapeHtml(b.movie_poster_url)}" alt="${escapeHtml(b.movie_title)}" style="width:72px;aspect-ratio:2/3;border-radius:10px;object-fit:cover;border:1px solid var(--border);" />
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <span class="badge badge-gold">${escapeHtml(b.booking_ref)}</span>
                    ${statusBadge(b.status)}
                    <span class="badge">${escapeHtml(b.screen_format)}</span>
                  </div>
                  <h3>${escapeHtml(b.movie_title)}</h3>
                  <div class="movie-meta">${escapeHtml(formatShowtime(b.start_time))} • ${escapeHtml(b.theater_name)} (${escapeHtml(b.screen_name)})</div>
                  <div style="font-size:0.86rem;margin-top:6px;">
                    <strong>Seats:</strong> ${seatsTxt} &nbsp;•&nbsp;
                    <strong>Total:</strong> ${formatMoney(b.total_amount)}
                  </div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
                  <button class="btn btn-sm view-ticket-btn" data-ref="${escapeHtml(b.booking_ref)}">View E-Ticket QR</button>
                  ${
                    canCancel
                      ? `<button class="btn btn-danger btn-sm cancel-booking-btn" data-ref="${escapeHtml(b.booking_ref)}">Cancel Ticket</button>`
                      : ""
                  }
                </div>
              </div>
            `;
            })
            .join("")}
        </div>
      `;

      myBookingsContainer.querySelectorAll(".view-ticket-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const booking = list.find((item) => item.booking_ref === btn.dataset.ref);
          if (booking) openTicketModal(booking);
        });
      });

      myBookingsContainer.querySelectorAll(".cancel-booking-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const booking = list.find((item) => item.booking_ref === btn.dataset.ref);
          if (booking) cancelBookingWithModal(booking);
        });
      });
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  init();
})();
