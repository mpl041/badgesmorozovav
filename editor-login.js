import { configuration, signIn, logout, sessionKey } from "./editor-access.js";

const list = document.getElementById("admin-app");
const root = list || document.getElementById("add-event-app");
const login = document.createElement("section");
login.id = "editor-login";
login.innerHTML = `
  <style>
    #editor-login {max-width:420px;margin:clamp(24px,10vh,110px) auto;padding:0 16px;color:#17243a}
    #editor-login form {padding:28px;background:white;border:1px solid #dce3ef;
      border-radius:16px;box-shadow:0 4px 18px #142c550d}
    #editor-login a {font-size:14px;text-decoration:none;color:#2358c5}
    #editor-login a:hover {text-decoration:underline}
    #editor-login h1 {font-size:24px;line-height:1.2;margin:24px 0}
    #editor-login label {display:block;font-size:15px;margin:0 0 8px}
    #editor-login input,#editor-login button {width:100%;font:inherit;min-height:46px;
      padding:10px 12px;border-radius:9px;border:1px solid #abbcd4}
    #editor-login button {background:#225adb;border:0;color:white;margin-top:18px;cursor:pointer}
    #editor-login button:disabled {opacity:.6;cursor:wait}
    #editor-login input:focus-visible {outline:2px solid #2563eb;outline-offset:2px}
    #editor-login [role=alert] {margin:12px 0 0;line-height:1.45;font-size:14px;color:#ae2424}
    #editor-login [role=alert]:empty {display:none}
  </style>
  <form method="post">
    <a href="./index.html">← К коллекции</a>
    <h1>Вход в редактор</h1>
    <label for="editor-password">Пароль</label>
    <input type="password" id="editor-password" autocomplete="current-password" required>
    <div role="alert" id="login-status"></div>
    <button type="submit" disabled>Войти</button>
  </form>`;
const form = login.querySelector("form");
const field = login.querySelector("input");
const button = login.querySelector("button");
const status = login.querySelector("[role=alert]");

async function showEditor() {
  if (list) {
    document.getElementById("logout").onclick = logout;
    await import("./admin.js?v=3");
  } else {
    await import("./add-event.js?v=3");
  }
  login.remove();
  root.hidden = false;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = "";
  try {
    const result = signIn(field.value);
    field.value = "";
    if (await result) return await showEditor();
    status.textContent = "Неверный пароль. Попробуйте ещё раз.";
    field.focus();
  } catch {
    status.textContent = "Не удалось открыть редактор. Проверьте соединение и разрешите хранение данных в браузере.";
  } finally {
    button.disabled = false;
  }
});

try {
  if (await sessionKey()) await showEditor();
  else {
    document.body.prepend(login);
    await configuration();
    button.disabled = false;
    field.focus({preventScroll:true});
  }
} catch {
  document.body.prepend(login);
  status.textContent = "Вход недоступен. Проверьте соединение и разрешите хранение данных в браузере, затем обновите страницу.";
}
