import { sessionKey } from "./editor-access.js";

const api = "https://api.github.com/repos/mpl041/badgesmorozovav";
const storeName = "badges:github:" + new URL(".", location.href).pathname;
const utf8 = new TextEncoder();
const decoder = new TextDecoder();
const conflict = "Коллекция изменилась на GitHub. Обновите страницу и проверьте новые данные перед сохранением.";
const sha = value => {
  if (!/^[0-9a-f]{40}$/.test(value)) throw Error("Некорректный ответ GitHub.");
  return value;
};
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const githubButton = document.getElementById("github-connect");
let credential, writing = false;

function showConnection() {
  if (!githubButton) return;
  githubButton.toggleAttribute("data-ready", !!credential);
  githubButton.textContent = credential ? "GitHub подключён" : "Подключить GitHub";
}
function forget() {
  credential = null;
  localStorage.removeItem(storeName);
  sessionStorage.removeItem(storeName);
  showConnection();
}
async function restore() {
  const key = await sessionKey();
  if (!key) throw Error("Войдите в редактор.");
  if (credential) return;
  const saved = sessionStorage.getItem(storeName) || localStorage.getItem(storeName);
  if (saved) {
    try {
      const { iv, data } = JSON.parse(saved);
      credential = decoder.decode(await crypto.subtle.decrypt({
        name: "AES-GCM", iv: decode(iv), additionalData: utf8.encode(api)
      }, key, decode(data)));
    } catch { forget(); }
  }
  showConnection();
}
async function remember(value, persistent) {
  const key = await sessionKey();
  if (!key) throw Error("Сеанс завершён. Войдите снова.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: utf8.encode(api)
  }, key, utf8.encode(value));
  forget();
  const storage = persistent ? localStorage : sessionStorage;
  storage.setItem(storeName, JSON.stringify({iv: encode(iv), data: encode(data)}));
  credential = value;
  showConnection();
}

async function request(path, method = "GET", body, token = credential) {
  if (method !== "GET" && !token) throw Error("Для публикации подключите GitHub.");
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), body ? 120000 : 30000);
  let response;
  try {
    response = await fetch(api + path, {
      method, headers, body: body && JSON.stringify(body), signal: controller.signal,
      referrerPolicy: "no-referrer", cache: "no-store", credentials: "omit", redirect: "error"
    });
  } catch {
    throw Error(method === "PATCH"
      ? "GitHub не подтвердил публикацию. Проверьте список мероприятий перед повторной отправкой."
      : "Нет ответа от GitHub. Проверьте соединение и попробуйте ещё раз.");
  } finally { clearTimeout(timeout); }
  if (response.ok) return response.json();
  if (response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0")
    throw Error("Исчерпан лимит запросов GitHub. Подключите GitHub или повторите позже.");
  if ([401,403,404].includes(response.status) && token) {
    if (token === credential) forget();
    throw Error("Проверьте срок действия токена и доступ Contents: Read and write к badgesmorozovav. Подключите GitHub заново.");
  }
  if (response.status === 409 || (response.status === 422 && method === "PATCH"))
    throw Error(conflict);
  throw Error("GitHub не принял запрос (HTTP " + response.status + ").");
}

function connect() {
  const dialog = document.createElement("dialog");
  dialog.id = "github-dialog";
  dialog.setAttribute("aria-labelledby", "connect-heading");
  dialog.innerHTML = `
    <style>
      #github-dialog {width:min(440px,92vw);padding:26px;border:1px solid #dce3ef;border-radius:16px;
        color:#17243a;font:15px/1.5 Arial,sans-serif;box-shadow:0 18px 60px #142c5520}
      #github-dialog::backdrop {background:#142c5555}
      #github-dialog h2 {font-size:21px;margin:0 0 12px}
      #github-dialog p {margin:10px 0 16px;overflow-wrap:anywhere}
      #github-dialog a {color:#1d4ed8}
      #github-dialog input[type=password] {padding:10px;width:100%;border:1px solid #aabbd3;border-radius:8px;margin:6px 0 12px}
      #github-dialog button {font-size:14px;border:0;border-radius:8px;padding:10px 14px;background:#eef2fa;color:#17243a;cursor:pointer}
      #github-dialog button[type=submit] {background:#225adb;color:white}
      #github-dialog .actions {margin-top:20px;display:flex;gap:10px;flex-wrap:wrap}
      #github-dialog [role=alert] {color:#ae2424;font-size:14px}
    </style>
    <form>
      <h2 id="connect-heading">Подключить GitHub</h2>
      <p>Один раз разрешите редактору сохранять изменения в репозиторий.</p>
      <p><a href="https://github.com/settings/personal-access-tokens/new?name=Badges%20editor&amp;target_name=mpl041&amp;contents=write" target="_blank" rel="noopener noreferrer">Создать токен на GitHub</a>. Выберите Only select repositories → <b>badgesmorozovav</b> и Contents → <b>Read and write</b>.</p>
      <label for="github-credential">Токен GitHub (fine-grained)</label>
      <input type="password" autocomplete="off" spellcheck="false" id="github-credential" required>
      <label><input type="checkbox" id="github-remember" checked> Запомнить на этом личном устройстве</label>
      <p style="font-size:13px;color:#52647a">Токен хранится в браузере в зашифрованном виде. На общем компьютере снимите галочку.</p>
      <div role="alert"></div>
      <div class="actions">
        <button type="submit">Подключить</button>
        <button type="button" id="cancel-connect">Отмена</button>
        <button type="button" id="disconnect" hidden>Отключить</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const field = dialog.querySelector("input");
  const submit = dialog.querySelector("button[type=submit]");
  const error = dialog.querySelector("[role=alert]");
  const disconnect = dialog.querySelector("#disconnect");
  disconnect.hidden = !credential;
  disconnect.onclick = () => { forget(); dialog.close(); };
  dialog.querySelector("#cancel-connect").onclick = () => dialog.close();
  dialog.querySelector("form").onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    error.textContent = "";
    try {
      const value = field.value.trim();
      field.value = "";
      if (!/^github_pat_[A-Za-z0-9_]+$/.test(value)) throw Error("Нужен fine-grained токен GitHub, а не пароль.");
      const repo = await request("", "GET", null, value);
      if (repo.permissions?.push !== true) throw Error("Нужны права записи в репозиторий mpl041/badgesmorozovav.");
      if (!dialog.open) return;
      await remember(value, dialog.querySelector("#github-remember").checked);
      dialog.close("connected");
    } catch (err) { error.textContent = err.message; }
    finally { submit.disabled = false; }
  };
  return new Promise(resolve => {
    dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue === "connected"); };
    dialog.showModal();
  });
}
if (githubButton) githubButton.onclick = async () => {
  if (await connect()) {
    if (document.getElementById("panel-block").hidden) location.reload();
  }
};

function filesOf(tree) {
  if (tree.truncated || !Array.isArray(tree.tree)) throw Error("GitHub вернул неполный список файлов. Изменения остановлены.");
  const files = new Map(tree.tree.filter(item => item.type === "blob").map(item => [item.path, item.sha]));
  sha(files.get("events.json"));
  return files;
}
export async function readCollection() {
  await restore();
  let version, events;
  if (credential) {
    try {
      const files = filesOf(await request("/git/trees/main"));
      version = files.get("events.json");
      events = await readEvents(version);
    } catch (err) {
      if (credential) throw err;
    }
  }
  // The login and form work even before GitHub is connected. Never publish
  // a cached Pages snapshot without comparing it to the current branch.
  if (!events) {
    events = await Collection.published();
    version = { snapshot:JSON.stringify(events) };
  }
  if (!Array.isArray(events) || events.some(e => !e?.id) ||
      new Set(events.map(e => String(e.id))).size !== events.length)
    throw Error("Ошибка в списке мероприятий на GitHub.");
  return { version, events };
}
async function readEvents(version) {
  const blob = await request("/git/blobs/" + sha(version));
  return JSON.parse(decoder.decode(decode(blob.content)));
}
function base64(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("Не удалось прочитать вложение."));
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.readAsDataURL(file);
  });
}
const managed = /^(?:photos\/(?:[0-9a-f-]{36}\/(?:thumb|\d+(?:\.small)?)\.webp|new-[0-9a-f-]{36}\.(?:jpe?g|png|gif|webp|avif|small\.webp)(?:\.thumb\.webp)?)|talks\/[0-9a-f-]{36}\.(?:pdf|pptx?|docx?|odp))$/i;

export async function pendingPhoto(path) {
  if (!credential || !managed.test(path) || !path.startsWith("photos/new-")) return;
  const info = await request("/contents/" + path + "?ref=main");
  const blob = info.encoding === "base64" ? info : await request("/git/blobs/" + sha(info.sha));
  return new Blob([decode(blob.content)], {type:"application/octet-stream"});
}

export async function publish(version, events, additions, removed, message) {
  if (writing) throw Error("Сохранение уже выполняется.");
  writing = true;
  try {
    await restore();
    if (!credential && !await connect()) throw Error("Публикация отменена. Изменения не отправлены.");
    const [head] = await request("/commits?sha=main&per_page=1");
    const base = sha(head.commit.tree.sha);
    const current = filesOf(await request("/git/trees/" + base + "?recursive=1"));
    const currentVersion = current.get("events.json");
    if (version.snapshot) {
      if (JSON.stringify(await readEvents(currentVersion)) !== version.snapshot) throw Error(conflict);
    } else if (currentVersion !== version) throw Error(conflict);
    const tree = [];
    for (const path of removed) {
      if (managed.test(path) && current.has(path))
        tree.push({ path, type:"blob", mode:"100644", sha:null });
    }
    for (const [path, file] of additions) {
      if (!managed.test(path) || current.has(path)) throw Error("Проверьте путь вложения.");
      const blob = await request("/git/blobs", "POST", {content: await base64(file), encoding:"base64"});
      tree.push({ path, type:"blob", mode:"100644", sha:sha(blob.sha) });
    }
    const json = await request("/git/blobs", "POST", {
      content: JSON.stringify(events, null, 2) + "\n", encoding: "utf-8"
    });
    tree.push({ path:"events.json", type:"blob", mode:"100644", sha:sha(json.sha) });
    if (tree.length === 1 && currentVersion === json.sha) return currentVersion;
    const updated = await request("/git/trees", "POST", {base_tree:base, tree});
    const commit = await request("/git/commits", "POST", {
      message, tree:sha(updated.sha), parents:[sha(head.sha)]
    });
    // Publish all files at once. A concurrent commit must never be overwritten.
    const ref = await request("/git/refs/heads/main", "PATCH", {sha:sha(commit.sha), force:false});
    if (ref.object?.sha !== commit.sha) throw Error("Проверьте статус сохранения на GitHub.");
    return json.sha;
  } finally { writing = false; }
}
