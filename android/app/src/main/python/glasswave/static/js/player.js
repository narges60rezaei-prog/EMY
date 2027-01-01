"use strict";
// Playback engine: queue, shuffle, repeat, sleep timer. No page layout here.
const Player = (() => {
  const audio = document.getElementById("audio");
  const listeners = [];
  const state = { queue: [], index: -1, shuffle: false, repeat: "off", sleepAt: 0 };
  let original = [];   // queue order before shuffling
  let counted = false; // current track already added to history
  let failures = 0;    // stops an endless skip loop when every file fails

  const emit = (type, data) => listeners.forEach((fn) => fn(type, data));
  const current = () => state.queue[state.index] ?? null;

  function shuffled(items) {
    const list = items.slice();
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function play() {
    audio.play().catch((error) => {
      if (error.name !== "AbortError") emit("state");
    });
  }

  function load(autoplay = true) {
    const id = current();
    counted = false;
    if (id === null) {
      audio.removeAttribute("src");
      audio.load();
    } else {
      const speed = audio.playbackRate;
      audio.src = `/media/${id}`;
      audio.defaultPlaybackRate = speed;
      audio.playbackRate = speed;
      if (autoplay) play();
    }
    emit("track");
  }

  function start(ids, id) {
    original = ids.slice();
    if (state.shuffle) {
      state.queue = [id, ...shuffled(ids.filter((x) => x !== id))];
      state.index = 0;
    } else {
      state.queue = ids.slice();
      state.index = state.queue.indexOf(id);
    }
    failures = 0;
    load();
  }

  function next(automatic = false) {
    if (!state.queue.length) return;
    if (state.index < state.queue.length - 1) state.index++;
    else if (!automatic || state.repeat === "all") state.index = 0;
    else return emit("state");
    load();
  }

  function prev() {
    if (!state.queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    state.index = state.index > 0 ? state.index - 1 : state.queue.length - 1;
    load();
  }

  function toggle() {
    if (current() === null) return;
    audio.paused ? play() : audio.pause();
  }

  function setShuffle(on) {
    state.shuffle = on;
    const id = current();
    if (id !== null) {
      if (on) {
        state.queue = [id, ...shuffled(state.queue.filter((_, i) => i !== state.index))];
        state.index = 0;
      } else {
        state.queue = original.slice();
        state.index = state.queue.indexOf(id);
      }
    }
    emit("queue");
  }

  function enqueue(id, asNext) {
    if (current() === null) return start([id], id);
    if (id === current()) return;
    const old = state.queue.indexOf(id);
    if (old > -1) {
      state.queue.splice(old, 1);
      if (old < state.index) state.index--;
    }
    state.queue.splice(asNext ? state.index + 1 : state.queue.length, 0, id);
    original = original.filter((x) => x !== id).concat(id);
    emit("queue");
  }

  function remove(id) {
    original = original.filter((x) => x !== id);
    const at = state.queue.indexOf(id);
    if (at < 0) return;
    const wasCurrent = at === state.index;
    const wasPlaying = !audio.paused;
    state.queue.splice(at, 1);
    if (at < state.index) state.index--;
    if (!wasCurrent) return emit("queue");
    if (state.index >= state.queue.length) state.index = state.queue.length - 1;
    load(wasPlaying);
  }

  function jump(index) { state.index = index; load(); }

  function setSleep(minutes) {
    state.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
  }
  function checkSleep() {
    if (state.sleepAt && Date.now() >= state.sleepAt) {
      state.sleepAt = 0;
      audio.pause();
      emit("sleep");
    }
  }
  setInterval(checkSleep, 1000);

  audio.addEventListener("timeupdate", () => {
    checkSleep(); // timers are throttled in the background, media events are not
    if (!counted && audio.currentTime > 5) { counted = true; emit("played", current()); }
    emit("time");
  });
  audio.addEventListener("playing", () => { failures = 0; emit("state"); });
  for (const type of ["play", "pause"]) audio.addEventListener(type, () => emit("state"));
  audio.addEventListener("loadedmetadata", () => emit("time"));
  audio.addEventListener("ended", () => {
    if (state.repeat === "one") { audio.currentTime = 0; counted = false; play(); }
    else next(true);
  });
  audio.addEventListener("error", () => {
    if (current() === null) return;
    emit("error");
    if (++failures < state.queue.length) next(true);
  });

  return { audio, state, current, start, next, prev, toggle, play, setShuffle,
           enqueue, remove, jump, setSleep, on: (fn) => listeners.push(fn) };
})();
