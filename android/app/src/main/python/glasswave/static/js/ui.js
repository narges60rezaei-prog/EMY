"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const TITLES = { home: "خانه", library: "کتابخانه", search: "جستجو", favorites: "علاقه‌مندی‌ها" };
  const REPEAT = { off: "خاموش", all: "همه", one: "یک آهنگ" };
  const ui = { tracks: [], view: "home", tab: "songs", group: null, query: "", panel: "queue",
               loading: true, failed: false, menuId: null };
  const audio = Player.audio;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const byId = (id) => ui.tracks.find((t) => t.id === id);
  const artist = (t) => t.artist || "خواننده ناشناس";
  const album = (t) => t.album || "آلبوم ناشناس";
  const clock = (s) => {
    if (!Number.isFinite(s)) return "0:00";
    const total = Math.floor(s);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  };
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* optional */ } },
  };

  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { "X-GlassWave": "1", ...options.headers } });
    if (!response.ok) throw Object.assign(new Error(path), { status: response.status });
    return response.status === 204 ? null : response.json();
  }

  let toastTimer;
  function toast(text, keep = false) {
    clearTimeout(toastTimer);
    $("status").textContent = text;
    $("status").hidden = false;
    if (!keep) toastTimer = setTimeout(() => { $("status").hidden = true; }, 5000);
  }

  // ---------- rendering ----------
  const artHtml = (t, cls = "art") => t && t.has_art
    ? `<span class="${cls}" style="background-image:url(/art/${t.id})"></span>`
    : `<span class="${cls}">♪</span>`;

  const rows = (list) => `<div class="list">${list.map((t) => `
    <div class="track ${t.id === Player.current() ? "current" : ""}" data-id="${t.id}">
      <button class="main" data-play>${artHtml(t)}<span class="text"><b>${esc(t.title)}</b><small>${esc(artist(t))} · ${clock(t.duration)}</small></span></button>
      <button class="icon ${t.favorite ? "on" : ""}" data-fav aria-label="علاقه‌مندی" aria-pressed="${!!t.favorite}"><svg><use href="#i-heart"/></svg></button>
      <button class="icon" data-more aria-label="گزینه‌های بیشتر"><svg><use href="#i-more"/></svg></button>
    </div>`).join("")}</div>`;

  const empty = (title, text, button = false) => `<div class="empty"><b>${title}</b>${text}${button ? '<br><button class="primary" data-import>انتخاب فایل‌ها</button>' : ""}</div>`;

  let visible = []; // ids in the list on screen; becomes the queue on tap

  function section(title, list) {
    return list.length ? `<h3>${title}</h3>${rows(list)}` : "";
  }

  function renderView() {
    $("title").textContent = TITLES[ui.view];
    document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === ui.view));
    const view = $("view");
    if (ui.loading) { view.innerHTML = empty("در حال بارگذاری…", ""); return; }
    if (ui.failed) { view.innerHTML = empty("خطا در خواندن کتابخانه", '<br><button class="primary" data-retry>تلاش دوباره</button>'); return; }
    if (!ui.tracks.length) { view.innerHTML = empty("هنوز آهنگی ندارید", "فایل‌های MP3، WAV، FLAC یا M4A را اضافه کنید.", true); return; }

    let list = [];
    if (ui.view === "home") {
      const recent = ui.tracks.filter((t) => t.played_at).sort((a, b) => b.played_at - a.played_at).slice(0, 8);
      const added = ui.tracks.slice().sort((a, b) => b.added_at - a.added_at).slice(0, 12);
      view.innerHTML = section("اخیراً پخش‌شده", recent) + section("تازه اضافه‌شده", added);
    } else if (ui.view === "favorites") {
      list = ui.tracks.filter((t) => t.favorite);
      view.innerHTML = list.length ? rows(list) : empty("فهرست علاقه‌مندی خالی است", "روی قلب کنار هر آهنگ بزنید.");
    } else if (ui.view === "search") {
      if (!$("q")) view.innerHTML = '<input class="search" id="q" type="search" placeholder="نام آهنگ، خواننده یا آلبوم" aria-label="جستجو"><div id="results"></div>';
      $("q").value = ui.query;
      renderResults();
    } else {
      renderLibrary(view);
    }
  }

  function renderResults() {
    const q = ui.query.trim().toLocaleLowerCase();
    const list = q ? ui.tracks.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLocaleLowerCase().includes(q)) : [];
    $("results").innerHTML = list.length ? rows(list)
      : empty(q ? "چیزی پیدا نشد" : "در کتابخانه خود جستجو کنید", "");
  }

  function renderLibrary(view) {
    const tabs = `<div class="row tabs">${[["songs", "آهنگ‌ها"], ["artists", "خواننده‌ها"], ["albums", "آلبوم‌ها"]]
      .map(([key, label]) => `<button data-tab="${key}" class="${ui.tab === key ? "on" : ""}">${label}</button>`).join("")}</div>`;
    if (ui.tab === "songs") { view.innerHTML = tabs + rows(ui.tracks); return; }
    const keyOf = ui.tab === "artists" ? artist : album;
    const groups = new Map();
    for (const t of ui.tracks) {
      if (!groups.has(keyOf(t))) groups.set(keyOf(t), []);
      groups.get(keyOf(t)).push(t);
    }
    if (ui.group !== null && groups.has(ui.group)) {
      view.innerHTML = `${tabs}<h3>${esc(ui.group)}</h3>${rows(groups.get(ui.group))}`;
    } else {
      view.innerHTML = tabs + `<div class="cards">${[...groups].map(([name, list]) => `
        <button class="card glass" data-group="${esc(name)}">${artHtml(list.find((t) => t.has_art))}
        <span class="text"><b>${esc(name)}</b><small>${list.length} آهنگ</small></span></button>`).join("")}</div>`;
    }
  }

  function renderTrack() {
    const t = byId(Player.current());
    $("mini").hidden = !t;
    if (!t) { closeNow(); return; }
    const art = t.has_art ? `url(/art/${t.id})` : "";
    for (const [el, text] of [["mini-art", ""], ["now-art", ""]]) {
      $(el).style.backgroundImage = art;
      $(el).textContent = art ? text : "♪";
    }
    $("now-bg").style.backgroundImage = art;
    $("mini-title").textContent = $("now-title").textContent = t.title;
    $("mini-artist").textContent = artist(t);
    $("now-artist").textContent = `${artist(t)} — ${album(t)}`;
    $("now-fav").classList.toggle("on", !!t.favorite);
    if ("mediaSession" in navigator && window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: artist(t), album: t.album,
        artwork: t.has_art ? [{ src: `/art/${t.id}` }] : [] });
    }
    renderPanel();
  }

  async function renderPanel() {
    const panel = $("panel");
    const t = byId(Player.current());
    if (!t || $("now").hidden) return;
    if (ui.panel === "queue") {
      panel.innerHTML = `<div class="list">${Player.state.queue.map((id, i) => {
        const q = byId(id);
        return `<div class="track ${i === Player.state.index ? "current" : ""}"><button class="main" data-jump="${i}">${artHtml(q)}<span class="text"><b>${esc(q.title)}</b><small>${esc(artist(q))}</small></span></button></div>`;
      }).join("")}</div>`;
    } else if (!t.has_lyrics) {
      panel.innerHTML = empty("متنی ثبت نشده", "این فایل متن آهنگ داخلی ندارد.");
    } else {
      panel.innerHTML = empty("در حال بارگذاری…", "");
      try {
        const { lyrics } = await api(`/api/tracks/${t.id}/lyrics`);
        if (Player.current() === t.id && ui.panel === "lyrics") panel.innerHTML = `<pre>${esc(lyrics)}</pre>`;
      } catch { panel.innerHTML = empty("خطا در خواندن متن", ""); }
    }
  }

  function renderState() {
    const playing = !audio.paused;
    document.querySelectorAll(".play-use").forEach((u) => u.setAttribute("href", playing ? "#i-pause" : "#i-play"));
    // Keeps the Android process alive while music plays in the background.
    if (playing) window.Android?.startPlayback();
  }

  function renderTime() {
    const ratio = audio.duration ? audio.currentTime / audio.duration : 0;
    if (!seeking) $("seek").value = Math.round(ratio * 1000);
    $("mini-bar").style.width = `${ratio * 100}%`;
    $("time").textContent = clock(audio.currentTime);
    $("length").textContent = clock(audio.duration);
  }

  // ---------- actions ----------
  async function reload() {
    ui.failed = false;
    try { ui.tracks = await api("/api/tracks"); }
    catch { ui.failed = true; }
    ui.loading = false;
    renderView();
  }

  async function importFiles(files) {
    let added = 0, duplicate = 0, failed = 0;
    $("import").disabled = true;
    for (const [i, file] of files.entries()) {
      toast(`در حال افزودن ${i + 1} از ${files.length}…`, true);
      const body = new FormData();
      body.append("file", file);
      try { (await api("/api/tracks", { method: "POST", body })).created ? added++ : duplicate++; }
      catch { failed++; }
    }
    $("import").disabled = false;
    await reload();
    toast(`${added} آهنگ اضافه شد` + (duplicate ? `، ${duplicate} تکراری` : "") + (failed ? `، ${failed} فایل پشتیبانی نشد یا خطا داد` : ""));
  }

  async function toggleFavorite(id) {
    const t = byId(id);
    const value = !t.favorite;
    try {
      await api(`/api/tracks/${id}/favorite`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorite: value }) });
      t.favorite = value ? 1 : 0;
      renderView();
      if (id === Player.current()) $("now-fav").classList.toggle("on", value);
    } catch { toast("ذخیره نشد. دوباره تلاش کنید."); }
  }

  async function removeTrack(id) {
    if (!confirm("این آهنگ از کتابخانه حذف شود؟ فایل اصلی روی دستگاه باقی می‌ماند.")) return;
    try {
      await api(`/api/tracks/${id}`, { method: "DELETE" });
      Player.remove(id);
      ui.tracks = ui.tracks.filter((t) => t.id !== id);
      renderView();
      renderPanel();
    } catch { toast("حذف انجام نشد."); }
  }

  function openNow() { $("now").hidden = false; renderPanel(); }
  function closeNow() { $("now").hidden = true; }
  function closeSheet() { $("sheet").hidden = true; }

  // Used by the Android back button. Returns true when it handled the press.
  window.gwBack = () => {
    if (!$("sheet").hidden) closeSheet();
    else if (!$("now").hidden) closeNow();
    else if (ui.group !== null && ui.view === "library") { ui.group = null; renderView(); }
    else if (ui.view !== "home") { ui.view = "home"; renderView(); }
    else return false;
    return true;
  };

  $("nav").addEventListener("click", (e) => {
    const button = e.target.closest("[data-view]");
    if (button) { ui.view = button.dataset.view; ui.group = null; renderView(); window.scrollTo(0, 0); }
  });

  $("view").addEventListener("click", (e) => {
    const hit = (selector) => e.target.closest(selector);
    const row = hit(".track");
    if (hit("[data-import]")) $("files").click();
    else if (hit("[data-retry]")) { ui.loading = true; renderView(); reload(); }
    else if (hit("[data-tab]")) { ui.tab = hit("[data-tab]").dataset.tab; ui.group = null; renderView(); }
    else if (hit("[data-group]")) { ui.group = hit("[data-group]").dataset.group; renderView(); }
    else if (row) {
      const id = Number(row.dataset.id);
      if (hit("[data-play]")) {
        visible = [...row.parentElement.children].map((el) => Number(el.dataset.id));
        Player.start(visible, id);
      } else if (hit("[data-fav]")) toggleFavorite(id);
      else if (hit("[data-more]")) { ui.menuId = id; $("sheet-title").textContent = byId(id).title; $("sheet").hidden = false; }
    }
  });
  $("view").addEventListener("input", (e) => {
    if (e.target.id === "q") { ui.query = e.target.value; renderResults(); }
  });

  $("sheet").addEventListener("click", (e) => {
    const action = e.target.closest("[data-menu]")?.dataset.menu;
    if (!action && e.target !== $("sheet")) return;
    closeSheet();
    if (action === "next") Player.enqueue(ui.menuId, true);
    if (action === "queue") Player.enqueue(ui.menuId, false);
    if (action === "delete") removeTrack(ui.menuId);
  });

  document.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => Player[b.dataset.act]()));
  $("import").addEventListener("click", () => $("files").click());
  $("files").addEventListener("change", (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) importFiles(files);
  });
  $("open").addEventListener("click", openNow);
  $("close").addEventListener("click", closeNow);
  $("now-fav").addEventListener("click", () => toggleFavorite(Player.current()));
  $("panel").addEventListener("click", (e) => {
    const button = e.target.closest("[data-jump]");
    if (button) Player.jump(Number(button.dataset.jump));
  });
  document.querySelectorAll("[data-panel]").forEach((b) => b.addEventListener("click", () => {
    ui.panel = b.dataset.panel;
    document.querySelectorAll("[data-panel]").forEach((x) => x.classList.toggle("on", x === b));
    renderPanel();
  }));

  let seeking = false;
  $("seek").addEventListener("input", () => { seeking = true; });
  $("seek").addEventListener("change", (e) => {
    seeking = false;
    if (audio.duration) audio.currentTime = (e.target.value / 1000) * audio.duration;
  });

  function showModes() {
    const { shuffle, repeat } = Player.state;
    $("shuffle").classList.toggle("on", shuffle);
    $("shuffle").setAttribute("aria-pressed", shuffle);
    $("repeat").classList.toggle("on", repeat !== "off");
    $("repeat").setAttribute("aria-label", `تکرار: ${REPEAT[repeat]}`);
    $("repeat-one").hidden = repeat !== "one";
  }
  $("shuffle").addEventListener("click", () => {
    Player.setShuffle(!Player.state.shuffle);
    store.set("shuffle", Player.state.shuffle);
    showModes();
  });
  $("repeat").addEventListener("click", () => {
    Player.state.repeat = { off: "all", all: "one", one: "off" }[Player.state.repeat];
    store.set("repeat", Player.state.repeat);
    showModes();
  });
  $("volume").addEventListener("input", (e) => {
    audio.volume = e.target.value / 100;
    store.set("volume", Number(e.target.value));
  });
  $("speed").addEventListener("change", (e) => {
    audio.defaultPlaybackRate = audio.playbackRate = Number(e.target.value);
  });
  $("sleep").addEventListener("change", (e) => {
    const minutes = Number(e.target.value);
    Player.setSleep(minutes);
    toast(minutes ? `پخش تا ${minutes} دقیقه دیگر متوقف می‌شود.` : "تایمر خواب خاموش شد.");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { window.gwBack(); return; }
    if (e.target.closest("input, select, button") || e.ctrlKey || e.metaKey || e.altKey) return;
    const actions = {
      " ": () => Player.toggle(),
      ArrowRight: () => { audio.currentTime += 5; },
      ArrowLeft: () => { audio.currentTime -= 5; },
      KeyN: () => Player.next(),
      KeyP: () => Player.prev(),
    };
    const action = actions[e.key] || actions[e.code];
    if (action && Player.current() !== null) { e.preventDefault(); action(); }
  });

  if ("mediaSession" in navigator) {
    for (const [name, fn] of [["play", Player.play], ["pause", () => audio.pause()],
                              ["nexttrack", () => Player.next()], ["previoustrack", Player.prev]]) {
      navigator.mediaSession.setActionHandler(name, fn);
    }
  }

  Player.on((type, data) => {
    if (type === "track") { renderTrack(); renderView(); renderState(); renderTime(); }
    else if (type === "queue") renderPanel();
    else if (type === "state") renderState();
    else if (type === "time") renderTime();
    else if (type === "sleep") { $("sleep").value = "0"; toast("تایمر خواب: پخش متوقف شد."); }
    else if (type === "error") toast("پخش این فایل ممکن نشد.");
    else if (type === "played") {
      api(`/api/tracks/${data}/played`, { method: "POST" }).then(() => {
        const t = byId(data);
        if (t) t.played_at = Date.now() / 1000;
      }).catch(() => {});
    }
  });

  Player.state.shuffle = store.get("shuffle", false);
  Player.state.repeat = store.get("repeat", "off");
  $("volume").value = store.get("volume", 100);
  audio.volume = $("volume").value / 100;
  showModes();
  renderView();
  reload();
})();
