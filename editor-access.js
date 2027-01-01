// The verifier published on Pages is not the key used to protect the
// optional GitHub connection on this device.
const sessionName = "badges:access:" + new URL(".", location.href).pathname;
const idleLimit = 30 * 60 * 1000;
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
let settings, activeKey, deadline, timer;

export async function configuration() {
  if (!crypto.subtle) throw Error("Для входа используйте HTTPS.");
  if (!settings) {
    const response = await fetch("./editor-access.json", {cache: "no-store"});
    if (!response.ok) throw Error("Не удалось загрузить настройки входа.");
    const config = await response.json();
    if (config.iterations !== 600000 || decode(config.salt).length !== 16 ||
        decode(config.verifier).length !== 32) throw Error("Ошибка настроек входа.");
    settings = config;
  }
  return settings;
}

export function logout() {
  sessionStorage.removeItem(sessionName);
  sessionStorage.removeItem("badges:github:" + new URL(".", location.href).pathname);
  activeKey = null;
  location.replace("./admin.html?v=3");
}

function refresh() {
  if (Date.now() >= deadline) return logout();
  if (deadline - Date.now() > idleLimit - 15000) return;
  const current = sessionStorage.getItem(sessionName);
  if (!current) return logout();
  deadline = Date.now() + idleLimit;
  sessionStorage.setItem(sessionName, JSON.stringify({...JSON.parse(current), deadline}));
  clearTimeout(timer);
  timer = setTimeout(logout, idleLimit);
}

async function unlock(raw) {
  const config = await configuration();
  if (raw.length !== 32 || encode(await crypto.subtle.digest("SHA-256", raw)) !== config.verifier)
    return null;
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt","decrypt"]);
  deadline = Date.now() + idleLimit;
  sessionStorage.setItem(sessionName, JSON.stringify({key: encode(raw), deadline}));
  activeKey = key;
  timer = setTimeout(logout, idleLimit);
  for (const type of ["pointerdown","keydown","input","wheel","touchstart"]) {
    window.addEventListener(type, refresh, {passive:true});
  }
  window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() >= deadline) logout();
  });
  return key;
}

export async function signIn(password) {
  const config = await configuration();
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password),
    "PBKDF2", false, ["deriveBits"]);
  const raw = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt: decode(config.salt), iterations: config.iterations,
  }, material, 256);
  return unlock(new Uint8Array(raw));
}

export async function sessionKey() {
  if (activeKey && Date.now() < deadline) return activeKey;
  const stored = sessionStorage.getItem(sessionName);
  if (stored) {
    let raw;
    try {
      const data = JSON.parse(stored);
      if (data.deadline > Date.now()) raw = decode(data.key);
    } catch { /* Discard corrupt tab state. */ }
    sessionStorage.removeItem(sessionName);
    if (raw) return unlock(raw);
  }
  return null;
}
