"use strict";
const imgUrl = Collection.url,
  uploadFile = Collection.stage;
const $ = (id) => document.getElementById(id);
let photos = [],
  galleryPhotos = [],
  tags = [],
  talkPath = null,
  editingId = null;
let ready = false,
  busy = false,
  pendingUploads = 0,
  talkError = false;
let photoSequence = 0,
  gallerySequence = 0;
let savedSnapshot = null;
const requestedId = new URLSearchParams(window.location.search).get("id");
function setStatus(id, message, kind = "") {
  const el = $(id);
  el.textContent = message;
  el.className =
    "upload-status" +
    (id === "page-status" ? " page-status" : "") +
    (kind ? " " + kind : "");
}
function updateLock() {
  $("form-fields").disabled = !ready || busy || pendingUploads > 0;
}
function safeColor(color) {
  return /^#[0-9a-f]{6}$/i.test(String(color)) ? color : "#2563eb";
}
function renderTags() {
  const box = $("tags-list");
  box.replaceChildren();
  tags.forEach((tag, index) => {
    const row = document.createElement("div");
    row.className = "tag-row";
    const name = document.createElement("input");
    name.type = "text";
    name.placeholder = "Название тега";
    name.value = tag.name;
    name.setAttribute("aria-label", "Название тега " + (index + 1));
    name.addEventListener("input", () => {
      tag.name = name.value;
    });
    const color = document.createElement("input");
    color.type = "color";
    color.value = safeColor(tag.color);
    color.setAttribute("aria-label", "Цвет тега " + (index + 1));
    color.addEventListener("input", () => {
      tag.color = color.value;
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "tag-remove";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", "Убрать тег " + (index + 1));
    remove.addEventListener("click", () => {
      tags.splice(tags.indexOf(tag), 1);
      renderTags();
    });
    row.append(name, color, remove);
    box.appendChild(row);
  });
}
function renderExistingTags(events) {
  const seen = new Map();
  events.forEach((ev) =>
    (Array.isArray(ev.tags) ? ev.tags : []).forEach((t) => {
      if (t && typeof t.name === "string" && t.name.trim()) {
        const key = t.name.trim().toLowerCase();
        if (!seen.has(key)) seen.set(key, t);
      }
    }),
  );
  const box = $("existing-tags");
  box.replaceChildren();
  seen.forEach((t) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "existing-tag-chip";
    chip.style.background = safeColor(t.color);
    chip.textContent = t.name;
    chip.addEventListener("click", () => {
      if (
        !tags.some(
          (x) => x.name.trim().toLowerCase() === t.name.trim().toLowerCase(),
        )
      ) {
        tags.push({ name: t.name.trim(), color: safeColor(t.color) });
        renderTags();
      }
    });
    box.appendChild(chip);
  });
}
function renderPhotoList(list, id) {
  const box = $(id);
  box.replaceChildren();
  list.forEach((photo, index) => {
    const row = document.createElement("div");
    row.className = "photo-slot";
    if (photo.path) {
      const img = document.createElement("img");
      Collection.displayPhoto(img, photo.path);
      img.alt = "Фото " + (index + 1);
      row.appendChild(img);
    }
    const label = document.createElement("span");
    label.textContent = photo.error
      ? photo.error
      : photo.path
        ? "Фото " + (index + 1)
        : "Загрузка…";
    label.className =
      "upload-status" + (photo.error ? " error" : photo.path ? " ok" : "");
    row.appendChild(label);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "slot-remove";
    remove.textContent = "✕";
    remove.disabled = Boolean(photo.uploading);
    remove.setAttribute(
      "aria-label",
      "Убрать фото " + (index + 1) + " из формы",
    );
    remove.addEventListener("click", () => {
      const i = list.indexOf(photo);
      if (i >= 0) list.splice(i, 1);
      renderPhotoList(list, id);
    });
    row.appendChild(remove);
    box.appendChild(row);
  });
}
function renderPhotos() {
  renderPhotoList(photos, "photos-list");
  renderPhotoList(galleryPhotos, "gallery-list");
}
function validUploadMetadata() {
  if (!$("f-title-ru").value.trim() && !$("f-title-en").value.trim()) {
    setStatus(
      "submit-status",
      "Перед загрузкой укажите название мероприятия.",
      "error",
    );
    $("f-title-ru").focus();
    return false;
  }
  if (!$("f-date-start").value) {
    setStatus(
      "submit-status",
      "Перед загрузкой укажите дату начала мероприятия.",
      "error",
    );
    $("f-date-start").focus();
    return false;
  }
  return true;
}
async function uploadPhotos(files, category) {
  if (!ready || busy || pendingUploads || !files.length) return;
  if (!validUploadMetadata()) return;
  const list = category === "photo" ? photos : galleryPhotos,
    id = category === "photo" ? "photos-list" : "gallery-list";
  pendingUploads++;
  updateLock();
  setStatus("submit-status", "Идёт загрузка. Дождитесь завершения.");
  try {
    for (const file of files) {
      if (!ready) break;
      const slot = { path: null, uploading: true, error: null };
      list.push(slot);
      renderPhotoList(list, id);
      const index = category === "photo" ? ++photoSequence : ++gallerySequence;
      try {
        slot.path = await uploadFile(file, category, index);
      } catch (err) {
        slot.error = err.message;
      } finally {
        slot.uploading = false;
        renderPhotoList(list, id);
      }
    }
    if (ready) {
      if (list.some((p) => p.error))
        setStatus(
          "submit-status",
          "Некоторые фото не загрузились. Уберите ошибочные строки и загрузите файлы заново.",
          "error",
        );
      else
        setStatus(
          "submit-status",
          "Загрузка завершена. Для записи изменений сохраните мероприятие.",
          "ok",
        );
    }
  } finally {
    pendingUploads--;
    updateLock();
  }
}
function updateTalkUI() {
  const enabled = $("f-was-speaker").checked;
  $("talk-upload-section").hidden = !enabled;
  $("talk-remove-btn").hidden = !talkPath && !talkError;
  $("talk-file-link").hidden = !talkPath;
  if (talkPath) $("talk-file-link").href = imgUrl(talkPath);
  else $("talk-file-link").removeAttribute("href");
}
async function uploadTalk(file) {
  if (!file || !ready || busy || pendingUploads) return;
  if (!validUploadMetadata()) return;
  pendingUploads++;
  updateLock();
  talkError = false;
  setStatus("status-talk", "Загрузка…");
  try {
    const path = await uploadFile(file, "talk");
    talkPath = path;
    $("f-was-speaker").checked = true;
    setStatus("status-talk", "Загружено: " + file.name, "ok");
  } catch (err) {
    talkError = true;
    setStatus(
      "status-talk",
      err.message + (talkPath ? " Предыдущий файл остаётся выбранным." : ""),
      "error",
    );
  } finally {
    pendingUploads--;
    updateLock();
    updateTalkUI();
  }
}
function fillFormForEdit(ev) {
  editingId = ev.id;
  $("form-title").textContent = "Редактировать мероприятие";
  $("submit-event-btn").textContent = "Сохранить изменения";
  document.title = "Редактировать мероприятие";
  const values = {
    "f-title-ru": ev.title_ru,
    "f-title-en": ev.title_en,
    "f-date-start": ev.date_start,
    "f-date-end": ev.date_end || ev.date_start,
    "f-city": ev.city,
    "f-lat": ev.lat,
    "f-lon": ev.lon,
    "f-desc-ru": ev.description_ru,
    "f-desc-en": ev.description_en,
  };
  Object.entries(values).forEach(([id, value]) => {
    $(id).value = value ?? "";
  });
  photos = (Array.isArray(ev.photos) ? ev.photos : [])
    .filter(Boolean)
    .map((path) => ({ path, uploading: false, error: null }));
  galleryPhotos = (Array.isArray(ev.gallery_photos) ? ev.gallery_photos : [])
    .filter(Boolean)
    .map((path) => ({ path, uploading: false, error: null }));
  photoSequence = photos.length;
  gallerySequence = galleryPhotos.length;
  tags = (Array.isArray(ev.tags) ? ev.tags : [])
    .filter((t) => t && typeof t.name === "string")
    .map((t) => ({ name: t.name, color: safeColor(t.color) }));
  talkPath = ev.talk_file || null;
  $("f-was-speaker").checked = Boolean(ev.was_speaker || talkPath);
  if (talkPath) setStatus("status-talk", "Файл уже загружен", "ok");
  renderPhotos();
  renderTags();
  updateTalkUI();
}
function coordinate(id) {
  const text = $(id).value.trim();
  if (!text) return null;
  const value = Number(text.replace(",", "."));
  if (!Number.isFinite(value))
    throw new Error("Координаты должны быть числами.");
  return value;
}
function normalizedTags() {
  const result = [],
    seen = new Set();
  tags.forEach((t) => {
    const name = t.name.trim(),
      key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      result.push({ name, color: safeColor(t.color) });
    }
  });
  return result;
}
function readPayload() {
  return {
    title_ru: $("f-title-ru").value.trim(),
    title_en: $("f-title-en").value.trim(),
    date_start: $("f-date-start").value,
    date_end: $("f-date-end").value,
    city: $("f-city").value.trim(),
    lat: coordinate("f-lat"),
    lon: coordinate("f-lon"),
    description_ru: $("f-desc-ru").value,
    description_en: $("f-desc-en").value,
    photos: photos.filter((p) => p.path).map((p) => p.path),
    gallery_photos: galleryPhotos.filter((p) => p.path).map((p) => p.path),
    was_speaker: $("f-was-speaker").checked,
    talk_file: $("f-was-speaker").checked ? talkPath : null,
    tags: normalizedTags(),
  };
}
function validate(payload) {
  if (!payload.title_ru || !payload.date_start || !payload.date_end)
    throw new Error("Заполните название (RU) и обе даты.");
  if (payload.date_end < payload.date_start)
    throw new Error("Дата окончания не может быть раньше даты начала.");
  if (!payload.photos.length)
    throw new Error("Загрузите хотя бы одно основное фото.");
  if (photos.concat(galleryPhotos).some((p) => p.uploading))
    throw new Error("Дождитесь завершения загрузок.");
  if (photos.concat(galleryPhotos).some((p) => p.error))
    throw new Error(
      "Уберите ошибочные строки загрузки или загрузите файлы заново.",
    );
  if ($("f-was-speaker").checked && talkError)
    throw new Error(
      "Повторите загрузку файла доклада или уберите файл из формы.",
    );
  if ((payload.lat === null) !== (payload.lon === null))
    throw new Error("Укажите обе координаты или оставьте оба поля пустыми.");
  if (
    payload.lat !== null &&
    (Math.abs(payload.lat) > 90 || Math.abs(payload.lon) > 180)
  )
    throw new Error(
      "Широта должна быть от −90 до 90, долгота — от −180 до 180.",
    );
}
$("add-tag-btn").addEventListener("click", () => {
  tags.push({ name: "", color: "#2563eb" });
  renderTags();
});
$("add-photo-btn").addEventListener("click", () => $("file-photos").click());
$("add-gallery-btn").addEventListener("click", () => $("file-gallery").click());
$("file-photos").addEventListener("change", (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = "";
  uploadPhotos(files, "photo");
});
$("file-gallery").addEventListener("change", (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = "";
  uploadPhotos(files, "gallery");
});
$("talk-upload-btn").addEventListener("click", () => $("file-talk").click());
$("file-talk").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  uploadTalk(file);
});
$("f-was-speaker").addEventListener("change", updateTalkUI);
$("talk-remove-btn").addEventListener("click", () => {
  talkPath = null;
  talkError = false;
  setStatus("status-talk", "Файл убран из формы. Сохраните изменения.");
  updateTalkUI();
});
$("event-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!ready || busy || pendingUploads) return;
  busy = true;
  updateLock();
  try {
    const payload = readPayload();
    validate(payload);
    setStatus("submit-status", "Публикую мероприятие и файлы на GitHub…");
    editingId = await Collection.save(payload, editingId);
    savedSnapshot = JSON.stringify(payload);
    busy = false;
    location.replace("./admin.html?v=3&saved=1");
  } catch (err) {
    setStatus("submit-status", err.message, "error");
    busy = false;
    updateLock();
  }
});
window.addEventListener("beforeunload", (e) => {
  let changed = false;
  try {
    changed =
      savedSnapshot !== null && JSON.stringify(readPayload()) !== savedSnapshot;
  } catch (err) {
    changed = true;
  }
  if (pendingUploads || busy || changed) {
    e.preventDefault();
    e.returnValue = "";
  }
});
async function init() {
  try {
    const data = await Collection.open();
    if (!Array.isArray(data)) throw new Error("В файле не список мероприятий.");
    const events = data.filter((ev) => ev && typeof ev === "object");
    renderExistingTags(events);
    if (requestedId !== null) {
      const ev = events.find((item) => String(item.id) === requestedId);
      if (!ev)
        throw new Error(
          "Мероприятие с этим ID не найдено. Вернитесь к списку: пустая форма не будет сохранена вместо него.",
        );
      fillFormForEdit(ev);
    } else {
      renderPhotos();
      renderTags();
      updateTalkUI();
    }
    ready = true;
    updateLock();
    savedSnapshot = JSON.stringify(readPayload());
    setStatus("page-status", "");
  } catch (err) {
    setStatus(
      "page-status",
      "Не удалось открыть форму: " +
        err.message +
        " Перезагрузите страницу после устранения ошибки.",
      "error",
    );
  }
}
init();
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
