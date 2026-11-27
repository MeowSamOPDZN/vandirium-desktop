const { app, BrowserWindow, ipcMain, desktopCapturer, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const APP_URL = 'https://vandiriumappurlexe.vercel.app';
const TRUSTED_ORIGINS = [APP_URL, 'http://localhost:3000'];
const BRIDGE_VERSION = '1.0.0';
const CAPABILITIES = ['browser', 'desktop_vision', 'apps_files', 'shell'];

let mainWindow = null;
let activeShell = null;
let abortRequested = false;

// Only the Vandirium web app may call vandirium:* channels.
function isTrustedOrigin(event) {
  const url = event && event.senderFrame && event.senderFrame.url;
  if (!url) return false;
  return TRUSTED_ORIGINS.some((origin) => url.startsWith(origin));
}

function sendStatus(status) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('vandirium:status', status);
  }
}

function okResult(summary, data) {
  return data ? { ok: true, summary, data } : { ok: true, summary };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Vandirium',
    icon: path.join(__dirname, 'Vandirium.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(APP_URL);

  // Dev-only bridge check, run with VANDIRIUM_VERIFY_BRIDGE=1.
  if (process.env.VANDIRIUM_VERIFY_BRIDGE === '1') {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const result = await mainWindow.webContents.executeJavaScript(`(async () => {
          const b = window.vandiriumDesktop;
          if (!b) return { defined: false };
          const caps = await b.getCapabilities();
          const list = await b.executeAction({ type: 'file_list', label: 'list tmp', params: { path: '/tmp' } });
          const bad = await b.executeAction({ type: 'nope', label: 'bad', params: {} });
          return { defined: true, version: b.version, caps, listOk: list.ok, listCount: list.data && list.data.entries ? list.data.entries.length : -1, badOk: bad.ok, badError: bad.error || '' };
        })()`);
        console.log('BRIDGE_CHECK', JSON.stringify(result));
      } catch (err) {
        console.log('BRIDGE_CHECK_ERROR', err && err.message);
      }
      setTimeout(() => app.quit(), 500);
    });
  }
}

// Playwright browser, one persistent profile so logins stick around.
let browserContext = null;
let browserPage = null;

async function getBrowserPage() {
  if (browserPage && !browserPage.isClosed()) return browserPage;
  const { chromium } = require('playwright-core');
  const profileDir = path.join(app.getPath('userData'), 'vandirium-browser-profile');
  let lastError = null;
  for (const channel of ['chrome', 'msedge']) {
    try {
      browserContext = await chromium.launchPersistentContext(profileDir, {
        channel,
        headless: false
      });
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!browserContext) {
    throw new Error('No installed Chrome or Edge found: ' + (lastError && lastError.message));
  }
  const pages = browserContext.pages();
  browserPage = pages.length ? pages[0] : await browserContext.newPage();
  return browserPage;
}

async function pageText(page) {
  try {
    const text = await page.evaluate(() => (document.body ? document.body.innerText : ''));
    return (text || '').trim().slice(0, 3500);
  } catch {
    return '';
  }
}

async function pageInfo(page) {
  return {
    url: page.url(),
    title: await page.title().catch(() => ''),
    pageText: await pageText(page)
  };
}

async function waitSettled(page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
}

// Desktop mouse and keyboard. nut-js first, PowerShell user32 fallback.
let nut = null;
try {
  nut = require('@nut-tree-fork/nut-js');
} catch {
  nut = null;
}

function psEscapeSendKeys(text) {
  return String(text)
    .replace(/{/g, '{{}')
    .replace(/}/g, '{}}')
    .replace(/\+/g, '{+}')
    .replace(/\^/g, '{^}')
    .replace(/%/g, '{%}')
    .replace(/~/g, '{~}')
    .replace(/\(/g, '{(}')
    .replace(/\)/g, '{)}')
    .replace(/\[/g, '{[}')
    .replace(/\]/g, '{]}');
}

function runPowershell(script) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

const MOUSE_PS = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
'@;
`;

async function psMouseClick(x, y, button) {
  const down = button === 'right' ? '0x0008' : '0x0002';
  const up = button === 'right' ? '0x0010' : '0x0004';
  await runPowershell(`${MOUSE_PS} [Win32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}); [Win32]::mouse_event(${down},0,0,0,0); Start-Sleep -Milliseconds 60; [Win32]::mouse_event(${up},0,0,0,0);`);
}

async function psType(text) {
  const safe = psEscapeSendKeys(text).replace(/"/g, '""');
  await runPowershell(`$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys("${safe}");`);
}

const SENDKEYS_NAMES = {
  tab: '{TAB}', enter: '{ENTER}', escape: '{ESC}', esc: '{ESC}',
  backspace: '{BACKSPACE}', delete: '{DEL}', space: ' ',
  arrowup: '{UP}', arrowdown: '{DOWN}', arrowleft: '{LEFT}', arrowright: '{RIGHT}',
  home: '{HOME}', end: '{END}', pageup: '{PGUP}', pagedown: '{PGDN}',
  f1: '{F1}', f2: '{F2}', f3: '{F3}', f4: '{F4}', f5: '{F5}', f6: '{F6}',
  f7: '{F7}', f8: '{F8}', f9: '{F9}', f10: '{F10}', f11: '{F11}', f12: '{F12}'
};

function sendKeysFor(keys) {
  let prefix = '';
  let main = '';
  for (const key of keys) {
    const k = String(key).toLowerCase();
    if (k === 'control' || k === 'ctrl') prefix += '^';
    else if (k === 'alt') prefix += '%';
    else if (k === 'shift') prefix += '+';
    else if (k === 'meta' || k === 'windows' || k === 'win') throw new Error('Win key is not supported by the SendKeys fallback');
    else main = SENDKEYS_NAMES[k] || (k.length === 1 ? k : `{${k.toUpperCase()}}`);
  }
  return prefix + main;
}

async function psHotkey(keys) {
  const seq = sendKeysFor(keys);
  const safe = seq.replace(/"/g, '""');
  await runPowershell(`$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys("${safe}");`);
}

async function psScroll(deltaY) {
  const delta = Math.round(deltaY);
  await runPowershell(`${MOUSE_PS} [Win32]::mouse_event(0x0800,0,0,${delta},0);`);
}

const NUT_KEYS = {
  control: 'LeftControl', ctrl: 'LeftControl', alt: 'LeftAlt', shift: 'LeftShift',
  meta: 'LeftSuper', windows: 'LeftSuper', win: 'LeftSuper',
  tab: 'Tab', enter: 'Enter', escape: 'Escape', esc: 'Escape',
  backspace: 'Backspace', delete: 'Delete', space: 'Space',
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  f1: 'F1', f2: 'F2', f3: 'F3', f4: 'F4', f5: 'F5', f6: 'F6',
  f7: 'F7', f8: 'F8', f9: 'F9', f10: 'F10', f11: 'F11', f12: 'F12'
};

function nutKeyFor(key) {
  const k = String(key).toLowerCase();
  if (NUT_KEYS[k]) return nut.Key[NUT_KEYS[k]];
  if (k.length === 1) {
    const upper = k.toUpperCase();
    return nut.Key[upper] || nut.Key[k];
  }
  return null;
}

async function desktopClick(x, y, button) {
  if (nut) {
    const { mouse, Point } = nut;
    await mouse.move(new Point(Math.round(x), Math.round(y)));
    if (button === 'right') await mouse.rightClick();
    else await mouse.leftClick();
    return;
  }
  await psMouseClick(x, y, button);
}

async function desktopTypeText(text) {
  if (nut) {
    await nut.keyboard.type(text);
    return;
  }
  await psType(text);
}

async function desktopHotkey(keys) {
  if (nut) {
    const mapped = keys.map(nutKeyFor).filter(Boolean);
    if (!mapped.length) throw new Error('No known keys in hotkey');
    await nut.keyboard.pressKey(...mapped);
    return;
  }
  await psHotkey(keys);
}

async function desktopScroll(deltaY) {
  if (nut) {
    const steps = Math.max(1, Math.round(Math.abs(deltaY) / 100));
    if (deltaY > 0) await nut.mouse.scrollDown(steps);
    else await nut.mouse.scrollUp(steps);
    return;
  }
  await psScroll(deltaY);
}

// PowerShell runner with a 30s timeout and abort support.
function runShellCommand(command, cwd) {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
      cwd: cwd || undefined,
      windowsHide: true
    });
    activeShell = child;
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
    }, 30000);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => {
      clearTimeout(timer);
      activeShell = null;
      resolve({ ok: false, summary: 'Shell failed to start', error: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      activeShell = null;
      resolve(okResult(`Shell exited with code ${code}`, {
        stdout: stdout.slice(0, 6000),
        stderr: stderr.slice(0, 6000)
      }));
    });
  });
}

function checkAborted() {
  if (abortRequested) {
    abortRequested = false;
    throw new Error('Aborted by user');
  }
}

// One dispatcher for every vandirium action type.
async function executeAction(action) {
  const type = action && action.type;
  const params = (action && action.params) || {};
  if (!type) throw new Error('Action needs a type');
  checkAborted();

  switch (type) {
    case 'browser_open': {
      const page = await getBrowserPage();
      await page.goto(params.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitSettled(page);
      return okResult(`Opened ${params.url}`, await pageInfo(page));
    }
    case 'browser_search': {
      const page = await getBrowserPage();
      await page.goto(`https://www.google.com/search?q=${encodeURIComponent(params.query || '')}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitSettled(page);
      return okResult(`Searched for ${params.query}`, await pageInfo(page));
    }
    case 'browser_click': {
      const page = await getBrowserPage();
      if (params.selector) {
        await page.locator(params.selector).first().click({ timeout: 8000 });
      } else if (params.text) {
        await page.getByText(params.text, { exact: false }).first().click({ timeout: 8000 });
      } else {
        throw new Error('browser_click needs selector or text');
      }
      await waitSettled(page);
      return okResult('Clicked', await pageInfo(page));
    }
    case 'browser_type': {
      const page = await getBrowserPage();
      let locator;
      if (params.selector) locator = page.locator(params.selector).first();
      else if (params.label) locator = page.getByLabel(params.label, { exact: false }).first();
      else locator = page.locator('input, textarea').first();
      const inputType = await locator.evaluate((el) => el.type || '').catch(() => '');
      if (String(inputType).toLowerCase() === 'password') {
        return okResult('Password field detected. Pause for user.', { pageText: 'PASSWORD_FIELD_DETECTED' });
      }
      await locator.click({ timeout: 8000 });
      const text = params.text || '';
      try {
        await locator.fill(text, { timeout: 8000 });
      } catch {
        await locator.type(text, { timeout: 8000 });
      }
      if (params.pressEnter) await locator.press('Enter');
      await waitSettled(page);
      return okResult('Typed text', await pageInfo(page));
    }
    case 'browser_read_page': {
      const page = await getBrowserPage();
      const elements = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('a, button, input, select, textarea, [role="button"]').forEach((el) => {
          if (out.length >= 60) return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) return;
          out.push({
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.value || el.placeholder || el.getAttribute('aria-label') || '').trim().slice(0, 80),
            type: el.type || ''
          });
        });
        return out;
      }).catch(() => []);
      const info = await pageInfo(page);
      return okResult('Page read', { ...info, elements });
    }
    case 'browser_screenshot': {
      const page = await getBrowserPage();
      const shot = await page.screenshot({ type: 'jpeg', quality: 65 });
      return okResult('Screenshot captured', { screenshotBase64: shot.toString('base64') });
    }
    case 'desktop_screenshot': {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 }
      });
      if (!sources.length) throw new Error('No screen source found');
      return okResult('Desktop screenshot captured', {
        screenshotBase64: sources[0].thumbnail.toJPEG(65).toString('base64')
      });
    }
    case 'desktop_click': {
      await desktopClick(params.x || 0, params.y || 0, params.button);
      return okResult(`Clicked at ${params.x}, ${params.y}`);
    }
    case 'desktop_type': {
      await desktopTypeText(params.text || '');
      return okResult('Typed text on desktop');
    }
    case 'desktop_hotkey': {
      await desktopHotkey(params.keys || []);
      return okResult(`Pressed ${(params.keys || []).join('+')}`);
    }
    case 'desktop_scroll': {
      await desktopScroll(params.deltaY || 0);
      return okResult('Scrolled');
    }
    case 'app_launch': {
      if (params.args && params.args.length) {
        const child = spawn(params.target, params.args, { detached: true, stdio: 'ignore' });
        child.unref();
      } else {
        await shell.openPath(params.target);
      }
      return okResult(`Launched ${params.target}`);
    }
    case 'file_open': {
      await shell.openPath(params.path);
      return okResult(`Opened ${params.path}`);
    }
    case 'file_list': {
      const entries = await fs.promises.readdir(params.path, { withFileTypes: true });
      return okResult(`Listed ${params.path}`, {
        entries: entries.slice(0, 100).map((e) => e.name)
      });
    }
    case 'file_read': {
      const content = await fs.promises.readFile(params.path, 'utf8');
      return okResult(`Read ${params.path}`, { content: content.slice(0, 12000) });
    }
    case 'file_write': {
      await fs.promises.writeFile(params.path, params.content || '', 'utf8');
      return okResult(`Wrote ${params.path}`);
    }
    case 'shell_run': {
      return runShellCommand(params.command, params.cwd);
    }
    case 'request_human_input': {
      if (browserPage && !browserPage.isClosed()) {
        await browserPage.bringToFront().catch(() => {});
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
      return okResult('Paused for user input');
    }
    case 'task_complete': {
      return okResult((params && params.summary) || 'Done');
    }
    default:
      throw new Error(`Unknown action type: ${type}`);
  }
}

ipcMain.handle('vandirium:get-capabilities', (event) => {
  if (!isTrustedOrigin(event)) return { ok: false, error: 'Untrusted origin' };
  return {
    version: BRIDGE_VERSION,
    platform: process.platform,
    capabilities: CAPABILITIES
  };
});

ipcMain.handle('vandirium:execute-action', async (event, action) => {
  if (!isTrustedOrigin(event)) return { ok: false, error: 'Untrusted origin' };
  const type = action && action.type;
  sendStatus({ phase: 'started', type, label: action && action.label });
  try {
    const result = await executeAction(action);
    sendStatus({ phase: 'done', type, label: action && action.label, ok: result.ok });
    return result;
  } catch (err) {
    sendStatus({ phase: 'error', type, label: action && action.label, ok: false, error: err.message });
    return { ok: false, summary: 'Action failed', error: err.message || String(err) };
  }
});

ipcMain.handle('vandirium:abort', (event) => {
  if (!isTrustedOrigin(event)) return { ok: false, error: 'Untrusted origin' };
  abortRequested = true;
  if (activeShell) {
    try { activeShell.kill(); } catch { /* already gone */ }
    activeShell = null;
  }
  return { ok: true, summary: 'Aborted' };
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
