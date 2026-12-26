    (() => {
      "use strict";
      const API_BASES = [
        "https://de1.api.radio-browser.info/json",
        "https://de2.api.radio-browser.info/json",
        "https://all.api.radio-browser.info/json"
      ];
      // After AdSense approval, add the publisher client ID and manual slot IDs here.
      const ADSENSE = { clientId: "", slots: { hero: "", feed: "" } };
      const { india: INDIA_STATIONS, hindi: HINDI_STATIONS, marathi: MARATHI_STATIONS } = window.AJJU_STATIONS;
      const ALL_STATIONS = [...new Map([...HINDI_STATIONS, ...MARATHI_STATIONS].map((s) => [s.id, s])).values()];
      const PROFILES = ["Flat","Bass","Treble","Vocal","Dance"];
      const $ = (id) => document.getElementById(id);
      const els = {
        search: $("searchInput"), clearSearch: $("clearSearchBtn"), trending: $("trendingGrid"),
        trendingState: $("trendingState"), results: $("resultsGrid"), resultsState: $("resultsState"),
        resultsTitle: $("resultsTitle"), resultsCount: $("resultsCount"), resultsSubtitle: $("resultsSubtitle"),
        loadMore: $("loadMoreBtn"), hindi: $("hindiGrid"), marathi: $("marathiGrid"),
        favorites: $("favoritesGrid"), favoritesState: $("favoritesState"),
        recentSection: $("recentSection"), recent: $("recentGrid"), audio: $("audio"), toast: $("toast"),
        miniPlayer: $("miniPlayer"), fullPlayer: $("fullPlayer"), volume: $("volumeRange")
      };
      const store = {
        get(key, fallback) { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch { return fallback; } },
        set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
      };
      const curatedById = new Map(ALL_STATIONS.map((s) => [s.id, s]));
      let favorites = new Map((store.get("ajjuFmFavorites", []) || []).filter((s) => curatedById.has(s.id)).map((s) => [s.id, curatedById.get(s.id)]));
      let recent = (store.get("ajjuFmRecent", []) || []).filter((s) => curatedById.has(s.id)).map((s) => curatedById.get(s.id));
      let trending = INDIA_STATIONS;
      let queue = [];
      let current = curatedById.get((store.get("ajjuFmLastStation", null) || {}).id) || INDIA_STATIONS[0];
      let currentIndex = -1;
      let isPlaying = false;
      let isLoadingAudio = false;
      let resultState = { params: null, offset: 0, limit: 48, stations: [], title: "" };
      let searchTimer = null;
      let toastTimer = null;
      let sleepTimer = null;
      let playToken = 0;
      let requestSerial = 0;

      const icons = {
        play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
        heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6.2a5 5 0 1 1 7.5 6.4z"/></svg>',
        heartFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6.2a5 5 0 1 1 7.5 6.4z"/></svg>'
      };
      const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
      const clean = (value = "") => String(value || "").trim();
      const initials = (name = "FM") => clean(name).split(/\s+/).filter(Boolean).slice(0,2).map((w) => w[0]).join("").toUpperCase() || "FM";
      const flagEmoji = (code = "") => /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0))) : "🌐";
      const formatVotes = (votes) => votes >= 1000 ? `${(votes/1000).toFixed(votes >= 10000 ? 0 : 1)}k votes` : `${votes || 0} votes`;

      function toast(message) {
        els.toast.textContent = message;
        els.toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2600);
      }
      async function apiFetch(path) {
        let lastError = null;
        for (const base of API_BASES) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 12000);
          try {
            const response = await fetch(`${base}${path}`, { signal: controller.signal, headers: { "Accept": "application/json" } });
            clearTimeout(timer);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.json();
          } catch (error) {
            clearTimeout(timer);
            lastError = error;
          }
        }
        throw lastError || new Error("Radio directory unavailable");
      }
      function normalizeStation(raw) {
        const stream = clean(raw.url_resolved || raw.url);
        const tags = clean(raw.tags).split(",").map((t) => t.trim()).filter(Boolean);
        return {
          id: clean(raw.stationuuid) || `${clean(raw.name)}-${stream}`,
          name: clean(raw.name) || "Unknown Station",
          stream,
          homepage: clean(raw.homepage),
          favicon: clean(raw.favicon),
          country: clean(raw.country) || "Global",
          countryCode: clean(raw.countrycode).toUpperCase(),
          language: clean(raw.language),
          tags,
          codec: clean(raw.codec).toUpperCase(),
          bitrate: Number(raw.bitrate || 0),
          votes: Number(raw.votes || 0),
          clickCount: Number(raw.clickcount || 0)
        };
      }
      function isPlayable(station) {
        if (!station.stream || !station.stream.startsWith("https://")) return false;
        const lower = station.stream.toLowerCase();
        if ((lower.includes(".m3u8") || station.codec === "HLS") && !els.audio.canPlayType("application/vnd.apple.mpegurl")) return false;
        return true;
      }
      function prepareStations(rawList, limit = 48) {
        const seen = new Set();
        const stations = [];
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          const station = normalizeStation(raw);
          const key = station.id || station.stream;
          if (!isPlayable(station) || seen.has(key)) continue;
          seen.add(key);
          stations.push(station);
          if (stations.length >= limit) break;
        }
        return stations;
      }
      function stationArt(station, className = "station-art") {
        const img = station.favicon ? `<img src="${escapeHtml(station.favicon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
        return `<span class="${className}" aria-hidden="true">${escapeHtml(initials(station.name))}${img}</span>`;
      }
      function stationCard(station, queueName) {
        const fav = favorites.has(station.id);
        const active = current && current.id === station.id;
        const firstTag = station.tags[0] || station.language || "Live Radio";
        const quality = station.bitrate > 0 ? `${station.bitrate} kbps` : (station.codec || "Live");
        return `<article class="station-card tilt ${active ? "active" : ""}" data-station-id="${escapeHtml(station.id)}" data-queue="${escapeHtml(queueName)}" tabindex="0" role="button" aria-label="Play ${escapeHtml(station.name)}">
          ${stationArt(station)}
          <span class="station-main">
            <span class="station-name">${escapeHtml(station.name)}</span>
            <span class="station-meta">${flagEmoji(station.countryCode)} ${escapeHtml(station.country)} • ${escapeHtml(firstTag)}</span>
            <span class="station-tags"><span class="tag hot">${escapeHtml(quality)}</span><span class="tag">${escapeHtml(formatVotes(station.votes))}</span>${active && isPlaying ? '<span class="tag hot">Playing now</span>' : active && isLoadingAudio ? '<span class="tag hot">Connecting...</span>' : ""}</span>
          </span>
          <span class="card-actions">
            <button class="play-dot" type="button" data-action="play" aria-label="${active && isPlaying ? "Pause" : "Play"} ${escapeHtml(station.name)}">${active && isPlaying ? icons.pause : icons.play}</button>
            <button class="fav-btn ${fav ? "active" : ""}" type="button" data-action="favorite" aria-label="${fav ? "Remove" : "Save"} ${escapeHtml(station.name)} ${fav ? "from" : "to"} favourites">${fav ? icons.heartFill : icons.heart}</button>
          </span>
        </article>`;
      }
      const queueRegistry = new Map();
      function renderStations(container, stations, queueName) {
        queueRegistry.set(queueName, stations);
        container.innerHTML = stations.map((station) => stationCard(station, queueName)).join("");
        attachTilt(container);
      }
      function skeleton(container, count = 6) {
        container.innerHTML = Array.from({length: count}, () => '<div class="skeleton" aria-hidden="true"></div>').join("");
      }
      function stateBox(title, message, icon = "📻", retry = false) {
        return `<div class="state-box"><div class="big" aria-hidden="true">${icon}</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p>${retry ? '<button class="btn btn-primary" type="button" id="retryBtn">Try Again</button>' : ""}</div>`;
      }
      function attachTilt(scope = document) {
        if (!window.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
        scope.querySelectorAll(".tilt:not([data-tilt-ready])").forEach((card) => {
          card.dataset.tiltReady = "true";
          card.addEventListener("pointermove", (event) => {
            const rect = card.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            card.style.setProperty("--mx", `${x * 100}%`);
            card.style.setProperty("--my", `${y * 100}%`);
            card.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 5}deg) rotateY(${(x - 0.5) * 6}deg) translateY(-3px)`;
          });
          card.addEventListener("pointerleave", () => { card.style.transform = ""; });
        });
      }
      function showView(name) {
        const views = { home: "homeView", equalizer: "equalizerView", favorites: "favoritesView", results: "resultsView" };
        Object.entries(views).forEach(([key, id]) => { $(id).hidden = key !== name; });
        document.querySelectorAll("[data-nav]").forEach((button) => button.classList.toggle("active", button.dataset.nav === name));
        window.scrollTo({ top: 0, behavior: "smooth" });
        if (name === "favorites") renderFavorites();
      }
      function renderFeatured() {
        $("genreGrid").innerHTML = [
          ["Pure India", "trendingSection", "active"],
          ["All Hindi", "hindiSection", ""],
          ["Marathi FM", "marathiSection", ""],
          ["Bollywood", "bollywood", ""],
          ["Old Hindi", "old", ""],
          ["Hindi News", "news", ""]
        ].map(([label, target, active]) => target.endsWith("Section")
          ? `<button class="genre-chip ${active}" type="button" data-scroll="${target}">${label}</button>`
          : `<button class="genre-chip" type="button" data-local-filter="${target}">${label}</button>`).join("");
      }
      function loadTrending() {
        trending = INDIA_STATIONS;
        renderStations(els.trending, INDIA_STATIONS, "india");
        renderStations(els.hindi, HINDI_STATIONS, "hindi");
        renderStations(els.marathi, MARATHI_STATIONS, "marathi");
        $("stationCount").textContent = String(ALL_STATIONS.length);
        $("hindiCount").textContent = `${HINDI_STATIONS.length} stations`;
        $("marathiCount").textContent = `${MARATHI_STATIONS.length} stations`;
        els.trendingState.innerHTML = "";
        if (!current) setCurrentStation(INDIA_STATIONS[0], INDIA_STATIONS, false);
      }
      function openLocalResults(title, subtitle, stations) {
        resultState = { params: null, offset: stations.length, limit: 48, stations, title };
        els.resultsTitle.textContent = title;
        els.resultsSubtitle.textContent = subtitle || "";
        els.resultsCount.textContent = `${stations.length} stations found`;
        els.loadMore.hidden = true;
        renderStations(els.results, stations, "results");
        els.resultsState.innerHTML = stations.length ? "" : stateBox("Station nahi mila", "Hindi ya Marathi station ka naam try karo.", "🔎");
        showView("results");
      }
      async function openResults({ title, subtitle, params }) {
        const serial = ++requestSerial;
        resultState = { params: { ...params }, offset: 0, limit: 48, stations: [], title };
        els.resultsTitle.textContent = title;
        els.resultsSubtitle.textContent = subtitle || "";
        els.resultsCount.textContent = "Loading stations...";
        els.resultsState.innerHTML = "";
        els.loadMore.hidden = true;
        skeleton(els.results, 6);
        showView("results");
        await fetchResults(serial, false);
      }
      async function fetchResults(serial = requestSerial, append = false) {
        if (!resultState.params) return;
        const query = new URLSearchParams({
          ...resultState.params,
          hidebroken: "true",
          order: resultState.params.order || "votes",
          reverse: "true",
          limit: String(resultState.limit + 24),
          offset: String(resultState.offset)
        });
        try {
          const raw = await apiFetch(`/stations/search?${query.toString()}`);
          if (serial !== requestSerial) return;
          const fresh = prepareStations(raw, resultState.limit);
          const existing = new Set(resultState.stations.map((s) => s.id));
          resultState.stations = append ? [...resultState.stations, ...fresh.filter((s) => !existing.has(s.id))] : fresh;
          resultState.offset += resultState.limit + 24;
          renderStations(els.results, resultState.stations, "results");
          els.resultsCount.textContent = `${resultState.stations.length} stations found`;
          els.resultsState.innerHTML = resultState.stations.length ? "" : stateBox("No radio stations found", "Try another station, country or genre name.", "🔎");
          els.loadMore.hidden = fresh.length < Math.min(24, resultState.limit);
        } catch (error) {
          if (serial !== requestSerial) return;
          if (!append) els.results.innerHTML = "";
          els.resultsCount.textContent = "Could not load stations";
          els.resultsState.innerHTML = stateBox("Something went wrong", "Please check your internet connection and try again.", "⚠️", true);
          const retry = $("retryBtn");
          if (retry) retry.addEventListener("click", () => fetchResults(serial, append));
        }
      }
      function saveFavorites() { store.set("ajjuFmFavorites", [...favorites.values()]); }
      function renderFavorites() {
        const list = [...favorites.values()];
        renderStations(els.favorites, list, "favorites");
        els.favoritesState.innerHTML = list.length ? "" : stateBox("No favourites yet", "Tap the heart icon on any station to save it here.", "🤍");
        $("clearFavoritesBtn").hidden = !list.length;
      }
      function renderRecent() {
        const list = recent.filter((s) => s && s.stream).slice(0, 6);
        els.recentSection.hidden = !list.length;
        if (list.length) renderStations(els.recent, list, "recent");
      }
      function toggleFavorite(station) {
        if (!station) return;
        if (favorites.has(station.id)) {
          favorites.delete(station.id);
          toast("Removed from favourites");
        } else {
          favorites.set(station.id, station);
          toast("Added to favourites ❤️");
        }
        saveFavorites();
        refreshStationLists();
        updatePlayerUI();
      }
      function refreshStationLists() {
        renderStations(els.trending, INDIA_STATIONS, "india");
        renderStations(els.hindi, HINDI_STATIONS, "hindi");
        renderStations(els.marathi, MARATHI_STATIONS, "marathi");
        if (resultState.stations.length) renderStations(els.results, resultState.stations, "results");
        renderRecent();
        if (!$("favoritesView").hidden) renderFavorites();
      }
      function setArtwork(element, station, fallback = "FM") {
        if (!station) { element.textContent = fallback; return; }
        element.innerHTML = `${escapeHtml(initials(station.name))}${station.favicon ? `<img src="${escapeHtml(station.favicon)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}`;
      }
      function setCurrentStation(station, stationQueue = [], autoplay = false) {
        if (!station) return;
        current = station;
        queue = stationQueue.length ? stationQueue : [station];
        currentIndex = Math.max(0, queue.findIndex((s) => s.id === station.id));
        store.set("ajjuFmLastStation", station);
        updatePlayerUI();
        refreshStationLists();
        if (autoplay) playCurrent();
      }
      function updatePlayerUI() {
        const station = current;
        const playIcon = isLoadingAudio ? icons.pause : (isPlaying ? icons.pause : icons.play);
        $("miniPlayBtn").innerHTML = playIcon;
        $("mainPlayBtn").innerHTML = playIcon;
        const fav = station && favorites.has(station.id);
        [$("miniFavBtn"), $("playerFavBtn")].forEach((button) => {
          button.innerHTML = fav ? icons.heartFill : icons.heart;
          button.classList.toggle("active", Boolean(fav));
        });
        document.body.classList.toggle("playing", isPlaying);
        $("playerStateLabel").textContent = isLoadingAudio ? "Connecting" : isPlaying ? "Playing" : "Paused";
        if (!station) return;
        const meta = `${station.country} • ${station.tags[0] || station.language || "Live Stream"}`;
        $("miniName").textContent = station.name;
        $("miniMeta").textContent = isLoadingAudio ? "Connecting to live stream..." : meta;
        $("heroStationName").textContent = station.name;
        $("heroStationMeta").textContent = meta;
        $("playerName").textContent = station.name;
        $("playerMeta").textContent = `${flagEmoji(station.countryCode)} ${station.country} • Live Stream`;
        $("eqStationName").textContent = station.name;
        $("eqStationMeta").textContent = meta;
        setArtwork($("miniArt"), station);
        setArtwork($("playerArt"), station);
        setArtwork($("playerPrevArt"), queue[(currentIndex - 1 + queue.length) % queue.length] || station);
        setArtwork($("playerNextArt"), queue[(currentIndex + 1) % queue.length] || station);
        setArtwork($("eqArt"), station, "AJJU FM");
        const heroArt = $("heroArt");
        heroArt.innerHTML = `<span><strong>AJJU<br>FM</strong><small>LIVE RADIO</small></span>${station.favicon ? `<img src="${escapeHtml(station.favicon)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}`;
        const pills = [
          station.bitrate > 0 ? `${station.bitrate} KBPS` : "LIVE",
          station.codec || "STREAM",
          station.language || "",
          formatVotes(station.votes)
        ].filter(Boolean);
        $("playerPills").innerHTML = pills.map((pill) => `<span class="tag">${escapeHtml(pill)}</span>`).join("");
        const homeLink = $("stationHomeLink");
        if (station.homepage && /^https?:\/\//i.test(station.homepage)) {
          homeLink.href = station.homepage;
          homeLink.hidden = false;
        } else {
          homeLink.hidden = true;
        }
        if ("mediaSession" in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: station.name,
            artist: `Ajju FM • ${station.country}`,
            album: "Pure India Hindi Marathi Radio",
            artwork: station.favicon ? [{ src: station.favicon, sizes: "512x512" }] : []
          });
          navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
        }
      }
      let hlsPlayer = null;
      let intendedPlaying = false;
      let stallTimer = null;
      let stallRecovered = false;
      function stopHls() { if (hlsPlayer) { try { hlsPlayer.destroy(); } catch {} hlsPlayer = null; } }
      function attachStream(url, forceNative = false) {
        stopHls();
        const isHls = /\.m3u8(\?|$)/i.test(url);
        if (isHls && !forceNative && window.Hls && window.Hls.isSupported()) {
          return new Promise((resolve, reject) => {
            let settled = false;
            const done = (fn, value) => { if (!settled) { settled = true; fn(value); } };
            hlsPlayer = new window.Hls({
              enableWorker: true,
              lowLatencyMode: false,
              maxBufferLength: 45,
              maxMaxBufferLength: 90,
              backBufferLength: 15,
              manifestLoadingMaxRetry: 4,
              levelLoadingMaxRetry: 4,
              fragLoadingMaxRetry: 6,
              fragLoadingRetryDelay: 800
            });
            hlsPlayer.loadSource(url);
            hlsPlayer.attachMedia(els.audio);
            hlsPlayer.on(window.Hls.Events.MANIFEST_PARSED, () => done(resolve));
            hlsPlayer.on(window.Hls.Events.ERROR, (event, data) => {
              if (!data || !data.fatal) return;
              if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) hlsPlayer.startLoad();
              else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) hlsPlayer.recoverMediaError();
              else done(reject, new Error("HLS stream failed"));
            });
            setTimeout(() => done(reject, new Error("Stream timeout")), 15000);
          });
        }
        els.audio.src = url;
        els.audio.load();
        return Promise.resolve();
      }
      function withTimeout(promise, ms) {
        return Promise.race([
          promise,
          new Promise((_, reject) => setTimeout(() => reject(new Error("Play timeout")), ms))
        ]);
      }
      async function playCurrent(attempt = 0, skipped = 0) {
        if (!current) {
          if (trending.length) setCurrentStation(trending[0], trending, true);
          else toast("Stations load ho rahe hain");
          return;
        }
        const token = ++playToken;
        intendedPlaying = true;
        try {
          isPlaying = false;
          isLoadingAudio = true;
          updatePlayerUI();
          refreshStationLists();
          await attachStream(current.stream, attempt > 0);
          await withTimeout(els.audio.play(), 12000);
          if (token !== playToken) return;
          isPlaying = true;
          isLoadingAudio = false;
          recent = [current, ...recent.filter((s) => s.id !== current.id)].slice(0, 12);
          store.set("ajjuFmRecent", recent);
          renderRecent();
          refreshStationLists();
          updatePlayerUI();
        } catch (error) {
          if (token !== playToken || !intendedPlaying) return;
          if (attempt < 1) {
            toast("Station connect ho raha hai, ek baar phir try kar rahi hoon...");
            await new Promise((resolve) => setTimeout(resolve, 800));
            if (token === playToken && intendedPlaying) return playCurrent(attempt + 1, skipped);
            return;
          }
          if (queue.length > 1 && skipped < 5) {
            toast("Ye station slow hai, next station chala rahi hoon...");
            currentIndex = (currentIndex + 1) % queue.length;
            current = queue[currentIndex];
            store.set("ajjuFmLastStation", current);
            updatePlayerUI();
            refreshStationLists();
            return playCurrent(0, skipped + 1);
          }
          intendedPlaying = false;
          isPlaying = false;
          isLoadingAudio = false;
          updatePlayerUI();
          toast("Station abhi play nahi ho raha. Dusra station try karo.");
        }
      }
      function pauseCurrent() {
        playToken++;
        intendedPlaying = false;
        clearTimeout(stallTimer);
        els.audio.pause();
        isPlaying = false;
        isLoadingAudio = false;
        updatePlayerUI();
        refreshStationLists();
      }
      function togglePlay() {
        if (isPlaying || isLoadingAudio) pauseCurrent();
        else playCurrent();
      }
      function playStation(station, stationQueue) {
        if (current && current.id === station.id && (isPlaying || isLoadingAudio)) {
          pauseCurrent();
          return;
        }
        setCurrentStation(station, stationQueue, true);
      }
      function stepStation(direction) {
        if (!queue.length) return;
        currentIndex = (currentIndex + direction + queue.length) % queue.length;
        setCurrentStation(queue[currentIndex], queue, true);
      }
      function shuffleStation() {
        const station = ALL_STATIONS[Math.floor(Math.random() * ALL_STATIONS.length)];
        toast(`Random India station: ${station.name}`);
        setCurrentStation(station, ALL_STATIONS, true);
      }
      function findStationFromCard(card) {
        const list = queueRegistry.get(card.dataset.queue) || [];
        return { station: list.find((s) => s.id === card.dataset.stationId), list };
      }
      function openFullPlayer() {
        els.fullPlayer.classList.add("open");
        els.fullPlayer.removeAttribute("inert");
        els.fullPlayer.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";
      }
      function closeFullPlayer() {
        els.fullPlayer.classList.remove("open");
        els.fullPlayer.setAttribute("inert", "");
        els.fullPlayer.setAttribute("aria-hidden", "true");
        document.body.style.overflow = "";
      }
      function initAds() {
        if (!ADSENSE.clientId) return;
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADSENSE.clientId)}`;
        script.crossOrigin = "anonymous";
        document.head.appendChild(script);
        document.querySelectorAll("[data-ad-slot]").forEach((slot) => {
          const slotId = ADSENSE.slots[slot.dataset.adSlot];
          if (!slotId) return;
          slot.querySelector(".ad-inner").innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${escapeHtml(ADSENSE.clientId)}" data-ad-slot="${escapeHtml(slotId)}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
          (window.adsbygoogle = window.adsbygoogle || []).push({});
        });
      }
      function initVisualizer() {
        const visualizer = $("visualizer");
        visualizer.innerHTML = Array.from({length: 36}, (_, i) => {
          const height = 28 + Math.round(Math.abs(Math.sin(i * .72)) * 68 + (i % 5) * 3);
          return `<i style="height:${Math.min(height, 100)}%;animation-delay:${(i % 12) * .07}s;animation-duration:${.75 + (i % 7) * .09}s"></i>`;
        }).join("");
        const savedProfile = store.get("ajjuFmProfile", "Flat");
        $("profileRow").innerHTML = PROFILES.map((profile) => `<button class="profile-btn ${profile === savedProfile ? "active" : ""}" type="button" data-profile="${profile}">${profile}</button>`).join("");
      }
      function bindEvents() {
        document.addEventListener("click", (event) => {
          const nav = event.target.closest("[data-nav]");
          if (nav) {
            event.preventDefault();
            if (nav.dataset.nav === "home") {
              els.search.value = "";
              els.clearSearch.classList.remove("show");
            }
            showView(nav.dataset.nav);
            return;
          }
          const scrollTarget = event.target.closest("[data-scroll]");
          if (scrollTarget) {
            showView("home");
            document.querySelectorAll(".dock button").forEach((btn) => btn.classList.toggle("active", btn === scrollTarget));
            setTimeout(() => $(scrollTarget.dataset.scroll).scrollIntoView({ behavior: "smooth", block: "start" }), 80);
            return;
          }
          const localFilter = event.target.closest("[data-local-filter]");
          if (localFilter) {
            const kind = localFilter.dataset.localFilter;
            const words = kind === "bollywood" ? ["bollywood","filmy","mirchi","hungama"] : kind === "old" ? ["old","retro","90s","kishore","rafi","lata","mukesh","gold","classic","60s"] : ["news","aaj tak","akashvani","vividh","rainbow","fm gold"];
            const list = HINDI_STATIONS.filter((station) => words.some((w) => `${station.name} ${station.tags.join(" ")}`.toLowerCase().includes(w)));
            openLocalResults(localFilter.textContent.trim(), "Sirf India ke checked Hindi stations.", list);
            return;
          }
          const profile = event.target.closest("[data-profile]");
          if (profile) {
            document.querySelectorAll("[data-profile]").forEach((b) => b.classList.toggle("active", b === profile));
            store.set("ajjuFmProfile", profile.dataset.profile);
            toast(`Preset updated: ${profile.dataset.profile.toUpperCase()}`);
            return;
          }
          const card = event.target.closest(".station-card");
          if (card) {
            const { station, list } = findStationFromCard(card);
            if (!station) return;
            if (event.target.closest('[data-action="favorite"]')) toggleFavorite(station);
            else playStation(station, list);
          }
        });
        document.addEventListener("keydown", (event) => {
          const card = event.target.closest && event.target.closest(".station-card");
          if (card && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            const { station, list } = findStationFromCard(card);
            if (station) playStation(station, list);
          }
          if (event.key === "Escape") closeFullPlayer();
        });
        els.search.addEventListener("input", () => {
          const query = clean(els.search.value);
          els.clearSearch.classList.toggle("show", Boolean(query));
          clearTimeout(searchTimer);
          if (!query) { showView("home"); return; }
          if (query.length < 2) return;
          searchTimer = setTimeout(() => {
            const q = query.toLowerCase();
            const list = ALL_STATIONS.filter((station) => `${station.name} ${station.language} ${station.tags.join(" ")} ${station.state}`.toLowerCase().includes(q));
            openLocalResults(`Search: “${query}”`, "Sirf Pure India Hindi aur Marathi stations mein search.", list);
          }, 450);
        });
        els.clearSearch.addEventListener("click", () => {
          els.search.value = "";
          els.clearSearch.classList.remove("show");
          showView("home");
          els.search.focus();
        });
        $("searchFocusBtn").addEventListener("click", () => {
          els.search.scrollIntoView({ behavior: "smooth", block: "center" });
          setTimeout(() => els.search.focus(), 250);
        });
        $("shuffleBtn").addEventListener("click", shuffleStation);
        $("stationsNavBtn").addEventListener("click", () => {
          showView("home");
          setTimeout(() => $("trendingSection").scrollIntoView({ behavior: "smooth", block: "start" }), 80);
        });
        $("playTopBtn").addEventListener("click", () => {
          if (trending.length) playStation(trending[0], trending);
          else toast("Top station is still loading");
        });
        els.loadMore.addEventListener("click", () => fetchResults(requestSerial, true));
        $("clearFavoritesBtn").addEventListener("click", () => {
          if (!favorites.size) return;
          if (!window.confirm("Clear all favourite stations?")) return;
          favorites.clear();
          saveFavorites();
          renderFavorites();
          refreshStationLists();
          updatePlayerUI();
          toast("Favourites cleared");
        });
        $("miniPlayBtn").addEventListener("click", (event) => { event.stopPropagation(); togglePlay(); });
        $("miniFavBtn").addEventListener("click", (event) => { event.stopPropagation(); toggleFavorite(current); });
        els.miniPlayer.addEventListener("click", openFullPlayer);
        $("expandPlayerBtn").addEventListener("click", (event) => { event.stopPropagation(); openFullPlayer(); });
        $("closePlayerBtn").addEventListener("click", closeFullPlayer);
        $("mainPlayBtn").addEventListener("click", togglePlay);
        $("playerFavBtn").addEventListener("click", () => toggleFavorite(current));
        $("prevBtn").addEventListener("click", () => stepStation(-1));
        $("nextBtn").addEventListener("click", () => stepStation(1));
        els.volume.addEventListener("input", () => {
          els.audio.volume = Number(els.volume.value);
          store.set("ajjuFmVolume", els.audio.volume);
        });
        $("shareBtn").addEventListener("click", async () => {
          const text = current ? `Listen to ${current.name} on Ajju FM` : "Listen to live global radio on Ajju FM";
          const url = "https://ajju-fm.vercel.app/";
          try {
            if (navigator.share) await navigator.share({ title: "Ajju FM", text, url });
            else {
              await navigator.clipboard.writeText(`${text} ${url}`);
              toast("Share link copied");
            }
          } catch {}
        });
        $("sleepSelect").addEventListener("change", (event) => {
          clearTimeout(sleepTimer);
          const minutes = Number(event.target.value);
          if (!minutes) { toast("Sleep timer off"); return; }
          toast(`Sleep timer set for ${minutes} minutes`);
          sleepTimer = setTimeout(() => {
            pauseCurrent();
            event.target.value = "0";
            toast("Sleep timer finished");
          }, minutes * 60 * 1000);
        });
        els.audio.addEventListener("playing", () => { isPlaying = true; isLoadingAudio = false; updatePlayerUI(); refreshStationLists(); });
        els.audio.addEventListener("pause", () => { if (!els.audio.ended) { isPlaying = false; updatePlayerUI(); } });
        els.audio.addEventListener("waiting", () => {
          if (!intendedPlaying) return;
          isLoadingAudio = true; updatePlayerUI();
          clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            if (intendedPlaying && isPlaying && !stallRecovered && els.audio.readyState < 3) {
              stallRecovered = true;
              playCurrent(1, 0);
            }
          }, 9000);
        });
        els.audio.addEventListener("playing", () => { clearTimeout(stallTimer); stallRecovered = false; });
        els.audio.addEventListener("error", () => {
          if (!current || !els.audio.src) return;
          isPlaying = false; isLoadingAudio = false; updatePlayerUI();
          toast("This live stream is unavailable right now.");
        });
        if ("mediaSession" in navigator) {
          navigator.mediaSession.setActionHandler("play", playCurrent);
          navigator.mediaSession.setActionHandler("pause", pauseCurrent);
          navigator.mediaSession.setActionHandler("previoustrack", () => stepStation(-1));
          navigator.mediaSession.setActionHandler("nexttrack", () => stepStation(1));
        }
        const hero = $("hero");
        const turntable = $("turntable");
        if (window.matchMedia("(hover:hover) and (pointer:fine)").matches) {
          hero.addEventListener("pointermove", (event) => {
            const rect = hero.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width - .5;
            const y = (event.clientY - rect.top) / rect.height - .5;
            turntable.style.transform = `rotateX(${8 - y * 10}deg) rotateY(${-10 + x * 14}deg)`;
          });
          hero.addEventListener("pointerleave", () => { turntable.style.transform = ""; });
        }
      }
      function init() {
        $("year").textContent = new Date().getFullYear();
        const savedVolume = Number(store.get("ajjuFmVolume", 1));
        els.audio.volume = Number.isFinite(savedVolume) ? Math.min(1, Math.max(0, savedVolume)) : 1;
        els.volume.value = String(els.audio.volume);
        renderFeatured();
        initVisualizer();
        bindEvents();
        initAds();
        renderRecent();
        renderFavorites();
        if (current && current.stream) {
          queue = [current];
          currentIndex = 0;
        }
        updatePlayerUI();
        loadTrending();
      }
      init();
    })();
