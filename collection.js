// Only the editor imports the GitHub client. Visitors read static files from Pages.
const Collection = (() => {
  let events, version, github;
  const blobs = new Map(), urls = new Map();
  async function published(fresh=true) {
    for(let attempt=0;attempt<2;attempt++){
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),10000);
      try{
        const r=await fetch("./events.json",{signal:controller.signal,cache:(fresh||attempt)?"no-cache":"default"});
        if(!r.ok)throw Error("events.json: HTTP "+r.status);
        const data=await r.json();
        if(!Array.isArray(data))throw Error("Неверный формат events.json");
        return data;
      }catch(err){
        if(attempt)throw err;
      }finally{clearTimeout(timeout);}
    }
  }
  async function open() {
    const access = await import("./editor-access.js");
    if (!await access.sessionKey()) throw Error("Войдите в редактор.");
    github = await import("./editor-github.js");
    ({events, version} = await github.readCollection());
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
  function small(path) {
    if (/^photos\/[a-f0-9-]{36}\/\d+\.webp$/i.test(path)) return path.replace(/\.webp$/, ".small.webp");
    return /^photos\/new-[a-f0-9-]+\.[a-z0-9]+$/i.test(path) ? path.replace(/\.[^.]+$/,".small.webp") : path;
  }
  function thumbnail(path) {
    return blobs.has(path + ".thumb.webp") ? path + ".thumb.webp" : small(path);
  }
  // A newly committed photo can be available on GitHub before Pages finishes deploying.
  function displayPhoto(img, path) {
    if (github && path.startsWith("photos/new-") && !blobs.has(path)) {
      img.addEventListener("error", async () => {
        try {
          const copy = await github.pendingPhoto(path);
          if (copy) img.src = URL.createObjectURL(copy);
        } catch { /* The next page load will use the deployed copy. */ }
      }, {once:true});
    }
    img.src = url(path);
  }
  async function resized(image,w,h,quality){
    const scale=Math.min(1,w/image.naturalWidth,h/image.naturalHeight);
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext("2d");
    context.imageSmoothingQuality="high";
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if(blob)resolve(blob);else reject(Error("Не удалось создать миниатюру."));
    },"image/webp",quality));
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
    const path=(talk?"talks/":"photos/new-")+crypto.randomUUID()+"."+ext;
    if (!talk) {
      const test = new Image(),
        temp = URL.createObjectURL(file);
      try {
        test.src = temp;
        await test.decode();
        blobs.set(small(path), await resized(test,440,330,.76));
        blobs.set(path+".thumb.webp", await resized(test,166,246,.7));
      } catch {
        throw new Error("Не удалось открыть изображение.");
      } finally {
        URL.revokeObjectURL(temp);
      }
    }
    blobs.set(path, file);
    return path;
  }
  function referenced(data) {
    const paths = new Set();
    for (const event of data) {
      for (const path of [...(event.photos || []), ...(event.gallery_photos || [])]) {
        if (!path) continue;
        paths.add(path);
        paths.add(small(path));
      }
      if (event.thumbnail) paths.add(event.thumbnail);
      if (event.talk_file) paths.add(event.talk_file);
    }
    return paths;
  }
  async function write(next, message) {
    if (!github || !version) throw Error("Войдите в редактор.");
    const paths = referenced(next);
    const additions = [...blobs].filter(([path]) => paths.has(path));
    const removed = [...referenced(events)].filter(path => !paths.has(path));
    version = await github.publish(version, next, additions, removed, message);
    events = next;
  }
  async function save(payload, id) {
    const update = id !== null;
    const first=payload.photos[0];
    const thumb = thumbnail(first);
    const entry = {
      ...payload,
      thumbnail:thumb,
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
                  e.photos?.[0] === entry.photos[0] ? e.thumbnail : thumb,
              }
            : e,
        )
      : [...events, entry];
    await write(
      next.sort((a, b) => String(a.date_start).localeCompare(String(b.date_start))),
      update ? "Обновить мероприятие" : "Добавить мероприятие",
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
      "Обновить тег мероприятий",
    );
  }
  async function remove(id) {
    const next = events.filter(e => e.id !== id);
    if (next.length !== events.length - 1) throw Error("Мероприятие не найдено.");
    await write(next, "Удалить мероприятие и неиспользуемые файлы");
  }
  return { open, published, small, url, stage, save, rename, remove, displayPhoto,
    get events() { return events; }
  };
})();
