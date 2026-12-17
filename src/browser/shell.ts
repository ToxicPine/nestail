import { ScramjetController } from "@mercuryworkshop/scramjet/bundled";
import { BareMuxConnection } from "@mercuryworkshop/bare-mux";

const routePort = location.pathname.split("/")[1];
const targetOrigin = document.documentElement.dataset.target;

const scramjet = new ScramjetController({
  prefix: "/__scramjet/proxy/",
  files: {
    wasm: "/__scramjet/scramjet.wasm.wasm",
    all: "/__scramjet/scramjet.all.js",
    sync: "/__scramjet/scramjet.sync.js",
  },
  flags: {
    serviceworkers: true,
  },
});

await resetIncompleteScramjetDatabase();
await scramjet.openIDB();

const bareMux = new BareMuxConnection("/__baremux/worker.js");
await bareMux.setTransport("/__route-proxy/transport.js", [
  location.origin + "/__transport/" + routePort + "/",
]);
await bareMux.getTransport();

await navigator.serviceWorker.register("/__scramjet-sw.js", { scope: "/" });
await navigator.serviceWorker.ready;
await scramjet.init();

const frame = scramjet.createFrame();
frame.frame.style.cssText =
  "position:fixed;inset:0;width:100%;height:100%;border:0";
document.body.appendChild(frame.frame);

let pendingHistoryTarget: string | null = null;
let currentPublicPath = location.pathname + location.search + location.hash;
let pathHistory = [currentPublicPath];
let routeIndex = 0;

history.replaceState(currentHistoryState(), "", currentPublicPath);

frame.addEventListener("urlchange", syncHistoryFromFrame);
frame.addEventListener("navigate", syncHistoryFromFrame);

function syncHistoryFromFrame(event: { url: string }) {
  if (
    pendingHistoryTarget &&
    new URL(event.url).href === pendingHistoryTarget
  ) {
    pendingHistoryTarget = null;
    return;
  }

  const nextPath = publicPathFromTargetUrl(event.url);
  if (!nextPath || nextPath === currentPublicPath) return;

  currentPublicPath = nextPath;

  if (pathHistory[routeIndex - 1] === nextPath) {
    routeIndex -= 1;
    history.replaceState(currentHistoryState(), "", nextPath);
    return;
  }

  if (pathHistory[routeIndex + 1] === nextPath) {
    routeIndex += 1;
    history.replaceState(currentHistoryState(), "", nextPath);
    return;
  }

  pathHistory = pathHistory.slice(0, routeIndex + 1);
  pathHistory.push(nextPath);
  routeIndex += 1;
  history.pushState(currentHistoryState(), "", nextPath);
}

window.addEventListener("popstate", (event) => {
  const targetUrl = currentTargetUrl();
  currentPublicPath = location.pathname + location.search + location.hash;
  if (Number.isInteger(event.state?.routeIndex)) {
    routeIndex = event.state.routeIndex;
  }
  pendingHistoryTarget = new URL(targetUrl).href;
  frame.frame.contentWindow?.location.replace(scramjet.encodeUrl(targetUrl));
});

frame.go(currentTargetUrl());

async function resetIncompleteScramjetDatabase() {
  const databaseNames = await indexedDB.databases?.();
  if (
    databaseNames &&
    !databaseNames.some((database) => database.name === "$scramjet")
  ) {
    return;
  }

  const database = await openScramjetDatabase();
  if (!database) return;

  const requiredStores = [
    "config",
    "cookies",
    "redirectTrackers",
    "referrerPolicies",
    "publicSuffixList",
  ];
  const hasRequiredStores = requiredStores.every((store) =>
    database.objectStoreNames.contains(store),
  );
  database.close();

  if (hasRequiredStores) return;

  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("$scramjet");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function openScramjetDatabase() {
  return new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open("$scramjet");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve(null);
  });
}

function currentTargetUrl() {
  const parts = location.pathname.split("/");
  const port = parts[1] || routePort;
  if (port !== routePort) {
    return targetOrigin + "/";
  }

  const path = "/" + parts.slice(2).join("/");
  return targetOrigin + path + location.search + location.hash;
}

function publicPathFromTargetUrl(targetUrl: string) {
  const target = new URL(targetUrl);
  if (target.origin !== targetOrigin) return null;
  return "/" + routePort + target.pathname + target.search + target.hash;
}

function currentHistoryState() {
  return { ...(history.state ?? {}), routeIndex };
}
