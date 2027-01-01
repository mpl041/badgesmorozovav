(() => {
"use strict";
const $ = (id) => document.getElementById(id);
let ALL_EVENTS = [],
  selectedId = null,
  map,
  flags,
  labels,
  cities = [];
const preview = new URLSearchParams(location.search).get("preview") === "1";
$("preview-note").hidden = !preview;
const activeTagFilters = new Set();
$("pending-toggle").onchange = () => {
  $("group-list").close();
  renderMap();
};
const pending = (ev) => ev.location_pending === true;
const overviewURL = $("map-poster").getAttribute("src");
let overviewLayer, detailedLayer, loadingDetail=false, retryAfter=0;
const nearTimeline = typeof IntersectionObserver === "undefined" ? null :
  new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting || !target.isConnected || !target.dataset.src)continue;
      target.src=target.dataset.src;
      delete target.dataset.src;
      nearTimeline.unobserve(target);
    }
  },{root:$("timeline-scroll"),rootMargin:"0px 100px"});

function loadLibrary(name,globalName){
  if(window[globalName])return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.onload=()=>window[globalName]?resolve():reject(Error(name));
    script.onerror=()=>reject(Error(name));
    script.src="./vendor/"+name;
    document.head.append(script);
  });
}
async function mapData(name){
  const response=await fetch("./map/"+name+".json");
  if(!response.ok)throw Error(name+": HTTP "+response.status);
  return response.json();
}

function showDebug(text) {
  const el = $("debug-banner");
  if (el.textContent.includes(text)) return;
  el.textContent += (el.textContent ? "\n\n" : "") + text;
  el.style.display = "block";
}
// Report failures of this collection, not unrelated scripts in a host frame.
// Browser errors remain available in the console.
document.addEventListener("error", (event) => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.hasAttribute("src") || !img.isConnected) return;
  if(img.closest("#map")) return;
  if (img.dataset.original) {
    const original = img.dataset.original;
    delete img.dataset.original;
    img.src = original;
    return;
  }
  showDebug(lang === "ru" ? "Не удалось загрузить фотографию. Обновите страницу, чтобы повторить попытку." : "Could not load a photo. Reload the page to retry.");
}, true);
const UI_TEXT = {
  ru: {
    siteTitle: "Конференции и мероприятия",
    admin: "Админ",
    empty: "Выберите бейджик на ленте или на карте",
    talk: "Материалы доклада",
    noEvents: "Нет мероприятий для отображения",
    allTags: "Все теги",
    gallery: "Дополнительные фото",
  },
  en: {
    siteTitle: "Conferences & Events",
    admin: "Admin",
    empty: "Select a badge from the timeline or the map",
    talk: "Talk materials",
    noEvents: "No events to display",
    allTags: "All tags",
    gallery: "Additional photos",
  },
};
let lang = "ru";
try {
  const saved = localStorage.getItem("siteLang");
  if (saved === "ru" || saved === "en") lang = saved;
} catch (e) {}
function getLang() {
  return lang;
}
function applyUiText() {
  const t = UI_TEXT[lang];
  document.documentElement.lang = lang;
  document.title = t.siteTitle;
  $("site-title").textContent = t.siteTitle;
  $("admin-link-text").textContent = t.admin;
  $("info-empty").textContent = t.empty;
  ["ru", "en"].forEach((l) => {
    $("lang-" + l + "-btn").classList.toggle("active", l === lang);
    $("lang-" + l + "-btn").setAttribute("aria-pressed", String(l === lang));
  });
}
function setLang(value) {
  lang = value;
  try {
    localStorage.setItem("siteLang", lang);
  } catch (e) {}
  applyUiText();
  renderTagFilterBar();
  renderTimeline();
  renderMap();
  renderLabels();
  if (selectedId !== null) selectEvent(selectedId, false);
}
function evTitle(ev) {
  return (
    (lang === "ru" ? ev.title_ru : ev.title_en) ||
    ev.title_ru ||
    ev.title_en ||
    ""
  );
}
function evDesc(ev) {
  return (
    (lang === "ru" ? ev.description_ru : ev.description_en) ||
    ev.description_ru ||
    ev.description_en ||
    ""
  );
}
const imgUrl = (path) => Collection.url(path);
function photosOf(ev) {
  return Array.isArray(ev.photos) ? ev.photos.filter(Boolean) : [];
}
function galleryOf(ev) {
  return Array.isArray(ev.gallery_photos)
    ? ev.gallery_photos.filter(Boolean)
    : [];
}
function tagsOf(ev) {
  return Array.isArray(ev.tags)
    ? ev.tags.filter((t) => t && typeof t.name === "string" && t.name.trim())
    : [];
}
function safeColor(value) {
  return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(value))
    ? value
    : "#2563eb";
}
function coords(ev) {
  if (
    ev.lat == null ||
    ev.lon == null ||
    String(ev.lat).trim() === "" ||
    String(ev.lon).trim() === ""
  )
    return null;
  const lat = Number(ev.lat),
    lon = Number(ev.lon);
  return Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
    ? [lat, lon]
    : null;
}
function fmtDateRange(ev) {
  const fmt = (s) =>
    String(s || "")
      .split("-")
      .reverse()
      .join("-");
  const start = fmt(ev.date_start),
    end = fmt(ev.date_end) || start;
  return start === end ? start : start + " – " + end;
}
function yearOf(ev) {
  return ev.year || String(ev.date_start || "").slice(0, 4);
}
const HOOK_SVG =
  '<svg class="badge-hook" width="24" height="32" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="6" r="4.5" fill="#6b7280"/><path d="M12 10V19C12 23 15 25.5 18 23.5C20.3 22 19.8 18.7 17.5 18.2C16 17.9 15.2 19 15.6 20.3" stroke="#6b7280" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>';
function flagSvg(color) {
  return (
    '<svg class="map-flag-icon" width="16" height="20" viewBox="0 0 16 20" xmlns="http://www.w3.org/2000/svg"><line x1="1" y1="1" x2="1" y2="19" stroke="#374151" stroke-width="1.6"/><path d="M1 1 L15 5 L1 9 Z" fill="' +
    safeColor(color) +
    '"/></svg>'
  );
}
function getAllTags() {
  const seen = new Map();
  ALL_EVENTS.forEach((ev) =>
    tagsOf(ev).forEach((t) => {
      const key = t.name.toLowerCase();
      if (!seen.has(key)) seen.set(key, t);
    }),
  );
  return Array.from(seen.values());
}
function visibleEvents() {
  return !activeTagFilters.size
    ? ALL_EVENTS
    : ALL_EVENTS.filter((ev) =>
        tagsOf(ev).some((t) => activeTagFilters.has(t.name.toLowerCase())),
      );
}
function chronologicalNumber(id) {
  const i = ALL_EVENTS.findIndex((e) => String(e.id) === String(id));
  return i < 0 ? "" : i + 1;
}
function renderTagFilterBar() {
  $("group-list").close();
  const bar = $("tag-filter-bar");
  bar.replaceChildren();
  const all = document.createElement("button");
  all.type = "button";
  all.className =
    "tag-filter-chip all-chip" + (!activeTagFilters.size ? " active" : "");
  all.textContent = UI_TEXT[lang].allTags;
  all.setAttribute("aria-pressed", String(!activeTagFilters.size));
  all.addEventListener("click", () => {
    activeTagFilters.clear();
    renderTagFilterBar();
    renderTimeline();
    renderMap();
  });
  bar.appendChild(all);
  getAllTags().forEach((t) => {
    const chip = document.createElement("button"),
      key = t.name.toLowerCase(),
      active = activeTagFilters.has(key);
    chip.type = "button";
    chip.className = "tag-filter-chip" + (active ? " active" : "");
    chip.style.borderColor = safeColor(t.color);
    if (active) {
      chip.style.background = safeColor(t.color);
      chip.style.color = ink(safeColor(t.color));
    }
    chip.textContent = t.name;
    chip.setAttribute("aria-pressed", String(active));
    chip.addEventListener("click", () => {
      if (activeTagFilters.has(key)) activeTagFilters.delete(key);
      else activeTagFilters.add(key);
      renderTagFilterBar();
      renderTimeline();
      renderMap();
    });
    bar.appendChild(chip);
  });
}
function ink(color) {
  const hex =
    color.length === 4
      ? color
          .slice(1)
          .split("")
          .map((c) => c + c)
          .join("")
      : color.slice(1);
  const [r, g, b] = hex
    .match(/../g)
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#101828" : "#fff";
}
async function loadEvents() {
  try {
    if(typeof Collection === "undefined")throw Error("collection.js");
    ALL_EVENTS = preview
      ? await Collection.open()
      : await Collection.published(false);
    ALL_EVENTS.sort((a, b) =>
      String(a.date_start).localeCompare(String(b.date_start)),
    );
    renderTagFilterBar();
    renderTimeline();
    renderMap();
  } catch (err) {
    $("timeline-scroll").replaceChildren();
    const retry=document.createElement("button");
    retry.type="button";retry.className="tag-filter-chip load-message";
    retry.textContent=lang==="ru"?"Загрузить бейджики ещё раз":"Retry loading badges";
    retry.onclick=()=>{
      $("debug-banner").textContent="";
      $("debug-banner").style.display="none";
      retry.disabled=true;
      loadEvents();
    };
    $("timeline-scroll").append(retry);
    showDebug(
      (lang === "ru"
        ? "Не удалось открыть коллекцию: "
        : "Collection error: ") + err.message,
    );
  }
}
function renderTimeline() {
  nearTimeline?.disconnect();
  const box = $("timeline-scroll");
  box.replaceChildren();
  const events = visibleEvents();
  if (selectedId !== null && !events.some((e) => e.id === selectedId)) {
    selectedId = null;
    $("info-empty").style.display = "";
    $("info-content").style.display = "none";
  }
  if (!events.length) {
    const msg = document.createElement("div");
    msg.id = "timeline-empty-msg";
    msg.textContent = UI_TEXT[lang].noEvents;
    box.appendChild(msg);
    return;
  }
  let lastYear = null;
  let offset = 0;
  const left=box.scrollLeft, right=left+box.clientWidth+50;
  events.forEach((ev) => {
    const item = document.createElement("div"),
      photos = photosOf(ev);
    item.className =
      "badge-item" + (photos.length === 1 ? " single-photo" : "");
    item.dataset.id = String(ev.id);
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.setAttribute("aria-label", evTitle(ev));
    if (String(yearOf(ev)) !== String(lastYear)) {
      const y = document.createElement("div");
      y.className = "year-label";
      y.textContent = yearOf(ev);
      item.appendChild(y);
      lastYear = yearOf(ev);
    }
    const hook = document.createElement("div");
    hook.innerHTML = HOOK_SVG;
    item.appendChild(hook.firstChild);
    if (photos[0]) {
      const img = document.createElement("img");
      img.decoding = "async";
      const source=imgUrl(ev.thumbnail || photos[0]);
      if((offset<=right && offset>=left-122)|| !nearTimeline){
        if(!nearTimeline && offset>right)img.loading="lazy";
        img.src=source;
      }else{
        img.dataset.src=source;
        nearTimeline.observe(img);
      }
      if(ev.thumbnail && smallPhoto(photos[0])!==photos[0] && ev.thumbnail!==smallPhoto(photos[0]))img.dataset.original=imgUrl(smallPhoto(photos[0]));
      img.alt = evTitle(ev);
      item.appendChild(img);
    }
    item.addEventListener("click", () => selectEvent(ev.id));
    item.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectEvent(ev.id);
      }
    });
    item.classList.toggle(
      "selected",
      selectedId !== null && String(ev.id) === String(selectedId),
    );
    box.appendChild(item);
    offset+=photos.length===1?124:46;
  });
}
function home() {
  const w = $("map").clientWidth;
  map.setView([34, 19], w < 480 ? 0.6 : Math.log2(w / 256), { animate: false });
}
// A trackpad pinch arrives as Ctrl+wheel in Chromium/Firefox, or as a
// relative scale in Safari. Let ordinary scrolling pass through to the page.
function bindTrackpadZoom(view) {
  const el = view.getContainer();
  const opts = { passive: false, capture: true };
  let target = view.getZoom(), last = -Infinity, frame = 0, anchor;
  let gestureZoom = null, touchCount = 0;

  function zoomAt(event, value) {
    const point = view.mouseEventToContainerPoint(event);
    anchor = view.getSize().contains(point) && point.x >= 0 && point.y >= 0
      ? point : view.getSize().divideBy(2);
    target = Math.min(view.getMaxZoom(), Math.max(view.getMinZoom(), value));
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const level = Math.round(target * 10) / 10;
      if (Math.abs(level - view.getZoom()) > 0.001) {
        view.setZoomAround(anchor, level, { animate: false });
      }
    });
  }
  el.addEventListener("wheel", event => {
    if (!event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    if (gestureZoom !== null || touchCount > 1) return;
    const now = performance.now();
    if (!frame && now - last > 180) target = view.getZoom();
    last = now;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    const change = -event.deltaY * unit / (100 * Math.LN2);
    zoomAt(event, target + Math.max(-1, Math.min(1, change)));
  }, opts);

  // Leaflet handles physical touchscreen gestures itself.
  for (const type of ["touchstart", "touchend", "touchcancel"]) {
    el.addEventListener(type, e => { touchCount = e.touches.length; },
      { passive: true, capture: true });
  }
  el.addEventListener("gesturestart", event => {
    if (touchCount > 1) return;
    event.preventDefault();
    gestureZoom = view.getZoom();
  }, opts);
  el.addEventListener("gesturechange", event => {
    if (gestureZoom === null || !(event.scale > 0)) return;
    event.preventDefault();
    zoomAt(event, gestureZoom + Math.log2(event.scale));
  }, opts);
  function endGesture() {
    gestureZoom = null;
    last = -Infinity;
  }
  el.addEventListener("gestureend", endGesture, true);
  window.addEventListener("blur", endGesture);
}
async function startMap() {
  try {
    await loadLibrary("leaflet.js","L");
    map = L.map("map", {
      zoomSnap: 0.1,
      zoomDelta: 1,
      minZoom: 0.3,
      maxZoom: 10,
      preferCanvas: true,
      attributionControl: false,
      maxBounds: [
        [-84, -180],
        [84, 180],
      ],
      maxBoundsViscosity: 1,
      scrollWheelZoom: false,
      touchZoom: true,
    });
    home();
    bindTrackpadZoom(map);
    overviewLayer=L.imageOverlay(overviewURL,[[-85.05112878,-180],[85.05112878,180]],{interactive:false});
    overviewLayer.once("load",()=>{ $("map-poster")?.remove() });
    overviewLayer.once("error",()=>{ $("map-poster")?.remove();loadDetail(true) });
    overviewLayer.addTo(map);
    L.control
      .attribution({ prefix: false })
      .addTo(map)
      .addAttribution("Natural Earth · Leaflet");
    const reset = L.control({ position: "topleft" });
    reset.onAdd = () => {
      const btn = L.DomUtil.create("button", "map-home");
      btn.type = "button";
      btn.title = "Весь мир / World";
      btn.textContent = "⤢";
      L.DomEvent.disableClickPropagation(btn);
      btn.onclick = home;
      return btn;
    };
    reset.addTo(map);
    labels = L.layerGroup().addTo(map);
    flags = L.layerGroup().addTo(map);
    map.on("moveend", () => { renderMap();loadDetail(); });
    renderMap();
    const selected=ALL_EVENTS.find(e=>e.id===selectedId);
    if(selected)focusOnMap(selected);
    mapData("major").then(places=>{
      if(!detailedLayer){cities=places;renderLabels();}
    }).catch(err=>console.warn("City labels:",err));
  } catch (err) {
    showDebug((lang==="ru"?"Интерактивная карта недоступна: ":"Map controls unavailable: ")+err.message);
  }
}
async function loadDetail(force=false){
  if(!map || detailedLayer || loadingDetail || (!force && (map.getZoom()<3.2 || Date.now()<retryAfter))) return;
  loadingDetail=true;
  try{
    const [world]=await Promise.all([mapData("countries-50m"),loadLibrary("topojson-client.min.js","topojson")]);
    detailedLayer=L.geoJSON(topojson.feature(world, world.objects.countries), {
      interactive: false,
      style: {
        color: "#a2bca9",
        weight: 0.75,
        fillColor: "#ebf2de",
        fillOpacity: 1,
      },
    }).addTo(map);
    overviewLayer.remove();
    mapData("cities").then(places=>{cities=places;renderLabels()}).catch(err=>console.warn("City labels:",err));
  } catch (err) {
    retryAfter=Date.now()+15000;
    console.warn("Detailed map:",err);
    if(force)showDebug(lang==="ru"?"Не удалось загрузить фон карты.":"Map background unavailable.");
  }finally{loadingDetail=false;}
}
function renderLabels() {
  if (!labels) return;
  labels.clearLayers();
  const busy = [],
    z = map.getZoom(),
    bounds = map.getBounds();
  flags.eachLayer((marker) => {
    const p = map.latLngToContainerPoint(marker.getLatLng());
    busy.push(
      { x: p.x - 6, y: p.y - 14, width: 42 },
      { x: p.x - 6, y: p.y - 5, width: 42 },
    );
  });
  for (const [lat, lon, ru, en, min] of cities) {
    if (z < min - 0.35 || !bounds.contains([lat, lon])) continue;
    const p = map.latLngToContainerPoint([lat, lon]);
    const name = lang === "ru" ? ru : en;
    const width = name.length * 7 + 15;
    if (
      p.x + width > map.getSize().x ||
      p.y < 10 ||
      p.y > map.getSize().y - 20 ||
      (p.x < 51 && p.y < 130)
    )
      continue;
    if (
      busy.some(
        (b) =>
          Math.abs(b.y - p.y) < 18 && b.x < p.x + width && b.x + b.width > p.x,
      )
    )
      continue;
    const span = document.createElement("span");
    span.textContent = name;
    L.marker([lat, lon], {
      icon: L.divIcon({
        className: "city",
        html: span,
        iconSize: [width, 16],
        iconAnchor: [2, 8],
      }),
      interactive: false,
      keyboard: false,
      zIndexOffset: -1500,
    }).addTo(labels);
    busy.push({ x: p.x, y: p.y, width });
  }
}
const dialog = $("group-list");
$("group-close").onclick=()=>dialog.close();
dialog.addEventListener("click",e=>{if(e.target===dialog)dialog.close()});
function groupClick(group) {
  if (group.length === 1) {
    selectEvent(group[0].id);
    return;
  }
  const content = $("group-items");
  content.replaceChildren();
  $("group-heading").textContent=(lang==="ru"?"Мероприятия":"Events")+" ("+group.length+")";
  for (const ev of group) {
    const btn = document.createElement("button");
    btn.className = "group-choice";
    btn.textContent = fmtDateRange(ev) + " · " + evTitle(ev);
    btn.onclick = () => {
      dialog.close();
      selectEvent(ev.id);
    };
    content.append(btn);
  }
  dialog.showModal();
  content.scrollTop=0;
}
function renderMap() {
  if (!flags) return;
  flags.clearLayers();
  const zoom = map.getZoom(),
    groups = [];
  $("map").classList.toggle("zoom-close", zoom >= 7);
  const entries = visibleEvents();
  const count = entries.filter(pending).length;
  $("pending-option").hidden = !count;
  $("pending-label").textContent =
    (lang === "ru"
      ? "Показать непроверенные координаты"
      : "Show unverified locations") +
    " (" +
    count +
    ")";
  for (const ev of entries) {
    if (pending(ev) && !$("pending-toggle").checked) continue;
    if (!coords(ev)) continue;
    const p = map.latLngToLayerPoint(coords(ev));
    const group = groups.find((g) => g.p.distanceTo(p) < (zoom >= 7 ? 33 : 38));
    if (group) group.list.push(ev);
    else groups.push({ p, list: [ev] });
  }
  for (const { list } of groups) {
    const selected = list.find((e) => e.id === selectedId),
      ev = selected || list[0],
      at = coords(ev);
    const html =
      flagSvg(tagsOf(ev)[0]?.color) +
      (list.length > 1 ? '<span class="count">' + list.length + "</span>" : "");
    const title =
      list.length > 1
        ? list.length + (lang === "ru" ? " мероприятий" : " events")
        : evTitle(ev);
    const icon = L.divIcon({
      className: "map-flag-wrap" + (selected ? " selected" : ""),
      html,
      iconSize: [16, 20],
      iconAnchor: [1, 19],
    });
    const marker = L.marker(at, {
      icon,
      title,
      zIndexOffset: selected ? 1200 : 0,
    }).addTo(flags);
    marker.getElement().setAttribute("aria-label", title);
    marker.on("click", () => groupClick(list));
  }
  renderLabels();
}
function markSelection() {
  renderMap();
}
function focusOnMap(ev) {
  if (pending(ev) && !$("pending-toggle").checked) return;
  const p = coords(ev);
  if (p && map) map.setView(p, Math.max(5, map.getZoom()), { animate: false });
}
let lightboxReturnFocus = null;
function openLightbox(src,placeholder) {
  lightboxReturnFocus = document.activeElement;
  const target=$("lightbox-img");
  target.dataset.requested=src;
  if(placeholder && placeholder!==src){
    target.src=placeholder;
    const large=new Image();
    large.onload=()=>{if(target.dataset.requested===src)target.src=src;};
    large.onerror=()=>{
      if(target.dataset.requested===src)showDebug(lang==="ru"?"Показана уменьшенная копия: оригинал недоступен.":"Showing preview: full image unavailable.");
    };
    large.src=src;
  }else target.src=src;
  $("lightbox-overlay").classList.add("open");
  $("lightbox-close").focus();
}
function closeLightbox() {
  const wasOpen = $("lightbox-overlay").classList.contains("open");
  $("lightbox-overlay").classList.remove("open");
  delete $("lightbox-img").dataset.requested;
  $("lightbox-img").removeAttribute("src");
  if (wasOpen && lightboxReturnFocus) lightboxReturnFocus.focus();
}
function makeZoomable(img) {
  img.classList.add("zoomable-photo");
  img.alt =
    img.alt || (lang === "ru" ? "Фотография мероприятия" : "Event photo");
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.addEventListener("click", (e) => {
    e.stopPropagation();
    openLightbox(img.dataset.full || img.src,img.src);
  });
  img.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openLightbox(img.dataset.full || img.src,img.src);
    }
  });
  return img;
}
function smallPhoto(path){
  if(/^photos\/[\da-f-]{36}\/\d+\.webp$/i.test(path))return path.replace(/\.webp$/, ".small.webp");
  return Collection.small?.(path)||path;
}
function appendPhoto(wrap, path) {
  const img = document.createElement("img");
  img.dataset.full=imgUrl(path);
  img.decoding="async";
  img.src=imgUrl(smallPhoto(path));
  if(img.src!==new URL(img.dataset.full,location.href).href) img.dataset.original=img.dataset.full;
  wrap.appendChild(makeZoomable(img));
}
function renderInfoPhotos(ev) {
  const box = $("info-photos-container"),
    photos = photosOf(ev);
  box.replaceChildren();
  const shown = photos.length <= 1 ? photos : photos.slice(1),
    wrap = document.createElement("div");
  wrap.className = shown.length <= 2 ? "info-photos-row" : "info-carousel";
  shown.forEach((p) => appendPhoto(wrap, p));
  box.appendChild(wrap);
  if (photos.length > 1) {
    const view = document.createElement("button");
    view.className = "view-badge";
    view.textContent =
      lang === "ru" ? "Увеличить фото из ленты" : "Enlarge timeline photo";
    view.onclick = () => openLightbox(imgUrl(photos[0]),ev.thumbnail && imgUrl(ev.thumbnail));
    box.append(view);
  }
}
function renderInfoGallery(ev) {
  const box = $("info-gallery-container"),
    photos = galleryOf(ev);
  box.replaceChildren();
  if (!photos.length) return;
  const title = document.createElement("div");
  title.className = "info-gallery-title";
  title.textContent = UI_TEXT[lang].gallery;
  box.appendChild(title);
  const wrap = document.createElement("div");
  wrap.className = "info-carousel";
  photos.forEach((p) => appendPhoto(wrap, p));
  box.appendChild(wrap);
}
function selectEvent(id, focus = true) {
  const ev = ALL_EVENTS.find((e) => String(e.id) === String(id));
  if (!ev) return;
  selectedId = ev.id;
  document
    .querySelectorAll(".badge-item")
    .forEach((el) =>
      el.classList.toggle("selected", el.dataset.id === String(ev.id)),
    );
  markSelection();
  if (focus) {
    focusOnMap(ev);
    const item = document.querySelector(".badge-item.selected");
    if (item) {
      const box = $("timeline-scroll");
      box.scrollLeft +=
        item.getBoundingClientRect().left -
        box.getBoundingClientRect().left -
        box.clientWidth / 2 +
        item.offsetWidth / 2;
    }
    if (innerWidth <= 1000)
      requestAnimationFrame(() =>
        $("right-panel").scrollIntoView({ block: "start" }),
      );
  }
  $("info-empty").style.display = "none";
  $("info-content").style.display = "block";
  $("info-number").textContent = chronologicalNumber(id);
  $("info-title").textContent = evTitle(ev);
  $("info-date").textContent = [fmtDateRange(ev), ev.city]
    .filter(Boolean)
    .join(" · ");
  renderInfoPhotos(ev);
  $("info-desc").textContent = evDesc(ev);
  const tags = $("info-tags");
  tags.replaceChildren();
  tagsOf(ev).forEach((t) => {
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.style.background = safeColor(t.color);
    chip.style.color = ink(safeColor(t.color));
    chip.textContent = t.name;
    tags.appendChild(chip);
  });
  const talk = $("info-talk");
  talk.replaceChildren();
  if (ev.talk_file) {
    const a = document.createElement("a");
    a.href = imgUrl(ev.talk_file);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "talk-file";
    a.textContent = UI_TEXT[lang].talk;
    talk.appendChild(a);
  }
  renderInfoGallery(ev);
}
document
  .querySelectorAll(".lang-switch button")
  .forEach((btn) =>
    btn.addEventListener("click", () => setLang(btn.dataset.lang)),
  );
$("timeline-scroll").addEventListener(
  "wheel",
  (e) => {
    const el = e.currentTarget;
    if (
      Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
      el.scrollWidth > el.clientWidth
    ) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  },
  { passive: false },
);
$("lightbox-overlay").addEventListener("click", closeLightbox);
$("lightbox-img").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeLightbox();
  if (e.key === "Tab" && $("lightbox-overlay").classList.contains("open")) {
    e.preventDefault();
    $("lightbox-close").focus();
  }
});
applyUiText();
$("badges-app").dataset.started="yes";
loadEvents();
startMap();
})();
