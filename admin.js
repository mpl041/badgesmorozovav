"use strict";
const $ = (id) => document.getElementById(id),
  imgUrl = Collection.url;
function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value)) ? value : "#2563eb";
}
function notice(message, ok = false) {
  const status = $("panel-status");
  status.toggleAttribute("data-ok", ok);
  status.textContent = message;
  if (message) status.scrollIntoView({block:"nearest"});
}
function fail(err) { notice(err.message); }
function loadAll(message = "") {
  $("panel-block").hidden = false;
  $("load-info").hidden = true;
  renderEvents(Collection.events);
  renderTags(Collection.events);
  notice(message, true);
}
async function deleteEvent(id, button) {
  const item = Collection.events.find(e => e.id === id);
  if (!item || !confirm("Удалить мероприятие «" + (item.title_ru || item.title_en) +
    "» с сайта? Фотографии и вложения, не используемые в других карточках, будут удалены из текущей версии репозитория.")) return;
  button.disabled = true;
  button.textContent = "Удаляю…";
  try {
    await Collection.remove(id);
    loadAll("Мероприятие удалено. Сайт обновляется.");
  } catch (err) {
    fail(err);
    button.disabled = false;
    button.textContent = "Удалить";
  }
}
function renderEvents(events) {
  const box = $("events-list");
  box.replaceChildren();
  if (!events.length) {
    const p = document.createElement("p");
    p.textContent = "Пока нет мероприятий.";
    box.appendChild(p);
    return;
  }
  events.forEach((ev) => {
    const row = document.createElement("div");
    row.className = "event-row";
    const info = document.createElement("div");
    info.className = "event-info";
    const photo = Array.isArray(ev.photos) ? ev.photos[0] : null;
    if (photo) {
      const img = document.createElement("img");
      Collection.displayPhoto(img, ev.thumbnail || photo);
      img.alt = ev.title_ru || "Бейджик";
      img.loading = "lazy";
      info.appendChild(img);
    }
    const text = document.createElement("span");
    text.textContent = [
      ev.date_start?.split("-").reverse().join("-"),
      ev.city,
      ev.title_ru || ev.title_en,
    ]
      .filter(Boolean)
      .join(" · ");
    info.appendChild(text);
    row.appendChild(info);
    const actions = document.createElement("div");
    actions.className = "event-actions";
    const edit = document.createElement("a");
    edit.className = "edit-btn";
    edit.textContent = "Редактировать";
    edit.href = "./add-event.html?v=3&id=" + encodeURIComponent(ev.id);
    actions.appendChild(edit);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete-btn";
    del.textContent = "Удалить";
    del.addEventListener("click", () => deleteEvent(ev.id, del));
    actions.appendChild(del);
    row.appendChild(actions);
    box.appendChild(row);
  });
}
function renderTags(events) {
  const box = $("tags-management-list"),
    seen = new Map();
  box.replaceChildren();
  events.forEach((ev) =>
    (Array.isArray(ev.tags) ? ev.tags : []).forEach((t) => {
      if (
        t &&
        typeof t.name === "string" &&
        t.name.trim() &&
        !seen.has(t.name.toLowerCase())
      )
        seen.set(t.name.toLowerCase(), t);
    }),
  );
  if (!seen.size) {
    const p = document.createElement("p");
    p.textContent = "Пока нет тегов.";
    box.appendChild(p);
    return;
  }
  seen.forEach((tag) => {
    const row = document.createElement("div");
    row.className = "tag-manage-row";
    const chip = document.createElement("span");
    chip.className = "current-tag-chip";
    chip.style.background = safeColor(tag.color);
    chip.textContent = tag.name;
    row.appendChild(chip);
    const name = document.createElement("input");
    name.type = "text";
    name.value = tag.name;
    name.setAttribute("aria-label", "Название тега " + tag.name);
    row.appendChild(name);
    const color = document.createElement("input");
    color.type = "color";
    color.value = safeColor(tag.color);
    color.setAttribute("aria-label", "Цвет тега " + tag.name);
    row.appendChild(color);
    const save = document.createElement("button");
    save.type = "button";
    save.className = "tag-save-btn";
    save.textContent = "Сохранить везде";
    save.addEventListener("click", async () => {
      const newName = name.value.trim();
      if (!newName) {
        window.alert("Название тега не может быть пустым");
        return;
      }
      if (
        !window.confirm(
          `Изменить тег «${tag.name}» на «${newName}» во всех мероприятиях, где он используется?`,
        )
      )
        return;
      save.disabled = true;
      save.textContent = "Сохраняю…";
      try {
        await Collection.rename(tag.name, newName, color.value);
        loadAll("Теги сохранены. Сайт обновляется.");
      } catch (err) {
        fail(err);
        save.disabled = false;
        save.textContent = "Сохранить везде";
      }
    });
    row.appendChild(save);
    box.appendChild(row);
  });
}
Collection.open()
  .then(() => {
    const saved = new URLSearchParams(location.search).has("saved");
    if (saved) history.replaceState(null, "", "./admin.html?v=3");
    loadAll(saved ? "Мероприятие сохранено на GitHub. Сайт обновляется." : "");
  })
  .catch((err) => {
    $("load-info").textContent = "Не удалось открыть редактор: " + err.message;
  });
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
