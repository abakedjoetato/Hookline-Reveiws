/*
 * TheQueue for Stream Deck.
 *
 * Each button calls TheQueue's control API with the host's control key
 * (made in Station settings > General > Stream Deck buttons). The key and
 * site address are saved in the plugin's global settings on this computer.
 */
/* global WebSocket, fetch */

const ACTIONS = {
  "live.thequeue.console.next": "next",
  "live.thequeue.console.played": "played",
  "live.thequeue.console.skip": "skip",
  "live.thequeue.console.submissions": "toggle-submissions",
  "live.thequeue.console.freeline": "toggle-free-line",
};
const POLL_MS = 5000;

let ws = null;
let pluginUUID = null;
let settings = { server: "https://thequeue.live", key: "" };
const visible = new Map(); // context -> action UUID

function send(payload) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function apiBase() {
  return String(settings.server || "https://thequeue.live").replace(/\/+$/, "") + "/api/v1/control";
}

async function call(path, method) {
  if (!settings.key) throw new Error("no-key");
  const res = await fetch(apiBase() + path, {
    method,
    headers: { Authorization: "Bearer " + settings.key },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body && body.message ? String(body.message) : "HTTP " + res.status);
  return body;
}

/** Show the live's state on every visible button */
function paint(status) {
  for (const [context, uuid] of visible) {
    if (!status) {
      send({ event: "setTitle", context, payload: { title: settings.key ? "Offline" : "Add key" } });
      continue;
    }
    if (uuid === "live.thequeue.console.next") {
      send({ event: "setTitle", context, payload: { title: status.live ? status.waiting + " waiting" : "Not live" } });
    } else if (uuid === "live.thequeue.console.submissions") {
      send({ event: "setState", context, payload: { state: status.submissionsOpen ? 0 : 1 } });
      send({ event: "setTitle", context, payload: { title: status.submissionsOpen ? "Open" : "Closed" } });
    } else if (uuid === "live.thequeue.console.freeline") {
      send({ event: "setState", context, payload: { state: status.freeLineOpen ? 0 : 1 } });
      send({ event: "setTitle", context, payload: { title: status.freeLineOpen ? "Free on" : "Free off" } });
    } else {
      send({ event: "setTitle", context, payload: { title: status.live ? "" : "Not live" } });
    }
  }
}

async function refresh() {
  if (!visible.size) return;
  if (!settings.key) return paint(null);
  try {
    paint(await call("/status", "GET"));
  } catch (e) {
    paint(null);
  }
}

async function press(context, uuid) {
  const action = ACTIONS[uuid];
  if (!action) return;
  try {
    const status = await call("/" + action, "POST");
    send({ event: "showOk", context });
    paint(status);
  } catch (e) {
    send({ event: "showAlert", context });
    refresh();
  }
}

// Stream Deck calls this when it loads the plugin
// eslint-disable-next-line no-unused-vars
function connectElgatoStreamDeckSocket(port, uuid, registerEvent) {
  pluginUUID = uuid;
  ws = new WebSocket("ws://127.0.0.1:" + port);
  ws.onopen = () => {
    send({ event: registerEvent, uuid });
    send({ event: "getGlobalSettings", context: uuid });
  };
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    switch (data.event) {
      case "didReceiveGlobalSettings":
        settings = Object.assign({ server: "https://thequeue.live", key: "" }, data.payload && data.payload.settings);
        refresh();
        break;
      case "willAppear":
        visible.set(data.context, data.action);
        refresh();
        break;
      case "willDisappear":
        visible.delete(data.context);
        break;
      case "keyUp":
        press(data.context, data.action);
        break;
      default:
        break;
    }
  };
  setInterval(refresh, POLL_MS);
}

window.connectElgatoStreamDeckSocket = connectElgatoStreamDeckSocket;
