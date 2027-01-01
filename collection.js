// Public pages never need browser storage. Only the editor and explicit preview read drafts.
const Collection = (() => {
  let db,
    base,
    rev,
    events,
    dirty = false;
  const blobs = new Map(),
    urls = new Map();
  const request = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  async function published() {
    const r = await fetch("./events.json", { cache: "no-store" });
    if (!r.ok) throw new Error("events.json: HTTP " + r.status);
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error("Неверный формат events.json");
    return data;
  }
  async function open() {
    const idb = indexedDB.open(
      "badges:" + new URL(".", location.href).pathname,
      1,
    );
    idb.onupgradeneeded = () => idb.result.createObjectStore("editor");
    db = await request(idb);
    const saved = await request(
      db.transaction("editor").objectStore("editor").get("draft"),
    );
    if (!saved) {
      events = await published();
      base = JSON.stringify(events);
      return events;
    }
    ({ base, events, rev } = saved);
    dirty = true;
    for (const [path, file] of saved.files) blobs.set(path, file);
    return events;
  }
  function url(path) {
    if (blobs.has(path)) {
      if (!urls.has(path)) urls.set(path, URL.createObjectURL(blobs.get(path)));
      return urls.get(path);
    }
    if (
      !/^(photos|talks)\//.test(path) ||
      path.split("/").some((s) => !s || s === ".." || s === ".")
    )
      return "";
    return "./" + path.split("/").map(encodeURIComponent).join("/");
  }
  async function stage(file, category) {
    const ext = file.name.split(".").pop().toLowerCase(),
      talk = category === "talk";
    if (!file.size || file.size > 24 * 1024 * 1024)
      throw new Error("Нужен непустой файл до 24 МБ.");
    if (
      talk
        ? !/^(pdf|pptx?|docx?|odp)$/.test(ext)
        : !/^(jpe?g|png|webp|avif|gif)$/.test(ext)
    )
      throw new Error(
        talk
          ? "Нужен PDF, PPT(X), DOC(X) или ODP."
          : "Нужен JPEG, PNG, WebP, GIF или AVIF.",
      );
    if (!talk) {
      const test = new Image(),
        temp = URL.createObjectURL(file);
      try {
        test.src = temp;
        await test.decode();
      } catch {
        throw new Error("Не удалось открыть изображение.");
      } finally {
        URL.revokeObjectURL(temp);
      }
    }
    const path =
      (talk ? "talks/" : "photos/") + crypto.randomUUID() + "." + ext;
    blobs.set(path, file);
    return path;
  }
  function referenced(data) {
    return new Set(
      data
        .flatMap((e) => [
          ...(e.photos || []),
          ...(e.gallery_photos || []),
          e.talk_file,
        ])
        .filter(Boolean),
    );
  }
  async function write(next) {
    const paths = referenced(next || []),
      files = [...blobs].filter(([key]) => paths.has(key));
    const newRev = crypto.randomUUID();
    const tx = db.transaction("editor", "readwrite"),
      store = tx.objectStore("editor");
    const current = await request(store.get("draft"));
    if (current?.rev !== rev) {
      tx.abort();
      throw new Error("Черновик изменён в другой вкладке. Обновите страницу.");
    }
    if (next === null) store.delete("draft");
    else store.put({ base, events: next, rev: newRev, files }, "draft");
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    events = next;
    rev = newRev;
    dirty = true;
  }
  async function save(payload, id) {
    const update = id !== null;
    const entry = {
      ...payload,
      year: payload.date_start.slice(0, 4),
      id: update ? id : crypto.randomUUID(),
    };
    const next = update
      ? events.map((e) =>
          String(e.id) === String(id)
            ? {
                ...e,
                ...entry,
                location_pending:
                  e.lat === entry.lat && e.lon === entry.lon
                    ? e.location_pending
                    : undefined,
                thumbnail:
                  e.photos?.[0] === entry.photos[0] ? e.thumbnail : undefined,
              }
            : e,
        )
      : [...events, entry];
    await write(
      next.sort((a, b) =>
        String(a.date_start).localeCompare(String(b.date_start)),
      ),
    );
    return entry.id;
  }
  async function rename(oldName, name, color) {
    const matches = (t) => t.name.toLowerCase() === oldName.toLowerCase();
    if (
      events.some((e) =>
        (e.tags || []).some(
          (t) => !matches(t) && t.name.toLowerCase() === name.toLowerCase(),
        ),
      )
    )
      throw new Error("Уже есть тег с таким названием.");
    await write(
      events.map((e) => ({
        ...e,
        tags: (e.tags || []).map((t) =>
          matches(t) ? { ...t, name, color } : t,
        ),
      })),
    );
  }
  async function download() {
    if (JSON.stringify(await published()) !== base)
      throw new Error(
        "Сайт изменился после создания черновика. Не заменяйте новые данные старым списком. Сверьте изменения в предпросмотре.",
      );
    const files = {
      "events.json": fflate.strToU8(JSON.stringify(events, null, 2) + "\n"),
    };
    for (const path of referenced(events))
      if (blobs.has(path))
        files[path] = new Uint8Array(await blobs.get(path).arrayBuffer());
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([fflate.zipSync(files, { level: 0 })], {
        type: "application/zip",
      }),
    );
    a.download = "badges-update.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return {
    open,
    published,
    url,
    stage,
    save,
    rename,
    download,
    get dirty() {
      return dirty;
    },
    get events() {
      return events;
    },
    remove: (id) => write(events.filter((e) => e.id !== id)),
    clear: () => write(null),
  };
})();
