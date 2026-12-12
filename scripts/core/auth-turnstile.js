const TURNSTILE_SITE_KEY = "0x4AAAAAAGsnULyOVuRqgVav";
const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let turnstileLoadPromise = null;
const widgets = new Map();

function loadTurnstile() {
  if (window.turnstile?.render) return Promise.resolve(window.turnstile);
  if (turnstileLoadPromise) return turnstileLoadPromise;

  turnstileLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.jcTurnstile = "true";
    script.addEventListener("load", () => {
      if (window.turnstile?.render) {
        resolve(window.turnstile);
      } else {
        turnstileLoadPromise = null;
        script.remove();
        reject(new Error("The security-check service did not initialize."));
      }
    }, { once: true });
    script.addEventListener("error", () => {
      turnstileLoadPromise = null;
      script.remove();
      reject(new Error("The security check could not load. Refresh the page and try again."));
    }, { once: true });
    document.head.appendChild(script);
  });

  return turnstileLoadPromise;
}

export async function mountAuthCaptcha(containerId) {
  const container = document.getElementById(containerId);
  if (!container) throw new Error("The security-check area is missing. Refresh the page and try again.");

  let state = widgets.get(containerId);
  if (state?.widgetId !== null && state?.widgetId !== undefined) return state.widgetId;
  if (state?.mountPromise) return state.mountPromise;
  if (!state) {
    state = { widgetId: null, token: null, mountPromise: null };
    widgets.set(containerId, state);
  }

  state.mountPromise = (async () => {
    const turnstile = await loadTurnstile();
    container.textContent = "";
    state.widgetId = turnstile.render(container, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: "auto",
      callback: (token) => { state.token = token; },
      "expired-callback": () => { state.token = null; },
      "error-callback": () => { state.token = null; },
    });
    return state.widgetId;
  })();

  try {
    return await state.mountPromise;
  } catch (error) {
    widgets.delete(containerId);
    throw error instanceof Error ? error : new Error("The security check could not load. Refresh the page and try again.");
  } finally {
    state.mountPromise = null;
  }
}

export async function getAuthCaptchaToken(containerId) {
  const state = widgets.get(containerId);
  if (!state || state.widgetId === null) {
    await mountAuthCaptcha(containerId);
    throw new Error("Complete the security check, then submit the form again.");
  }
  if (!state.token) throw new Error("Complete the security check before continuing.");
  return state.token;
}

export function resetAuthCaptcha(containerId) {
  const state = widgets.get(containerId);
  if (!state) return;
  state.token = null;
  if (state.widgetId !== null && window.turnstile?.reset) {
    try { window.turnstile.reset(state.widgetId); } catch (_) { /* A removed widget needs no further reset. */ }
  }
}
