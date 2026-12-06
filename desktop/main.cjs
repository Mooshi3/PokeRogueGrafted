// Desktop window for PokéRogue Grafted. Shows the built game in ./game straight from disk: no web server.
const { app, BrowserWindow, Menu, net, protocol, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const GAME_DIR = path.join(__dirname, "game");
const GAME_URL = "game://app/index.html";
// Sets the game's language to English, then opens the game
const DEFAULT_LANGUAGE_PATH = "/desktop-default-language";
const DEFAULT_LANGUAGE_PAGE =
  '<!doctype html><script>localStorage.setItem("prLang", "en");location.replace("index.html")</script>';

// The game loads its files with fetch and ES modules, which need a standard, secure origin (file:// isn't one).
protocol.registerSchemesAsPrivileged([
  {
    scheme: "game",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
// A scrollbar that flashes in while the game starts leaves it fitted to a smaller area than the window.
app.commandLine.appendSwitch("hide-scrollbars");

function serveGameFile(request) {
  let file;
  try {
    const { pathname } = new URL(request.url);
    if (pathname === DEFAULT_LANGUAGE_PATH) {
      return new Response(DEFAULT_LANGUAGE_PAGE, { headers: { "content-type": "text/html" } });
    }
    file = path.join(GAME_DIR, decodeURIComponent(pathname));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!file.startsWith(GAME_DIR + path.sep)) {
    return new Response(null, { status: 403 });
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return new Response(null, { status: 404 });
  }
  return net.fetch(pathToFileURL(file).toString());
}

/**
 * Left alone, the game takes its language from the system's language list the first time it runs, which can
 * be a language the player doesn't read. The graft text only exists in English, so the app's first run sets
 * English instead (once: after that the language is whatever the player picks in the game's settings).
 */
function getStartUrl() {
  const marker = path.join(app.getPath("userData"), "default-language-set");
  if (fs.existsSync(marker)) {
    return GAME_URL;
  }
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, "");
  } catch {
    return GAME_URL;
  }
  return `game://app${DEFAULT_LANGUAGE_PATH}`;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    backgroundColor: "#000000",
    icon: path.join(GAME_DIR, "logo512.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Links (wiki, Discord...) open in the normal browser, not in the game window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("game://app/")) {
      event.preventDefault();
    }
  });
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") {
      return;
    }
    if (input.key === "F11" || (input.key === "Enter" && input.alt)) {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === "F12") {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
  // Saves live in this window's local storage: write them to disk before the window goes away.
  win.on("close", () => win.webContents.session.flushStorageData());
  win.loadURL(getStartUrl());
  return win;
}

if (app.requestSingleInstanceLock()) {
  let mainWindow;
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    protocol.handle("game", serveGameFile);
    Menu.setApplicationMenu(null);
    mainWindow = createWindow();
  });
} else {
  app.quit();
}
