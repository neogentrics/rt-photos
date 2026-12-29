'use strict';
// Which of the system's own commands puts a picture on the desktop. Nothing is run here; main.js runs what this returns.
// The file's path only ever travels as an argument or an environment value, never inside a script's words.
const { pathToFileURL } = require('node:url');

const WINDOWS = `Add-Type -Namespace RT -Name Desk -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool SystemParametersInfo(uint action, uint param, string value, uint flags);'
if (-not [RT.Desk]::SystemParametersInfo(20, 0, $env:RT_WALLPAPER, 3)) { exit 1 }`;

/** The desktop, if this app knows how to set its wallpaper: 'windows', 'mac', 'gnome', 'cinnamon', 'mate', 'kde' or null. */
function desktop(platform, env) {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'mac';
  const names = String(env.XDG_CURRENT_DESKTOP || '').toLowerCase().split(':');
  if (names.includes('x-cinnamon') || names.includes('cinnamon')) return 'cinnamon';
  if (names.includes('mate')) return 'mate';
  if (names.includes('kde')) return 'kde';
  return names.some((n) => ['gnome', 'unity', 'budgie', 'pantheon'].includes(n)) ? 'gnome' : null;
}

/** An AppImage points the system's tools at its own libraries and settings lists; they get the system's instead. */
function systemEnv(env) {
  if (!env.APPIMAGE) return { ...env };
  const { LD_LIBRARY_PATH, GSETTINGS_SCHEMA_DIR, ...rest } = env;
  return rest;
}

/** The commands for `file`: [{ run, args, env, may }] ('may': it is fine if this one fails), or null. */
function commands(platform, env, file) {
  const kind = desktop(platform, env);
  const vars = systemEnv(env);
  const one = (run, args, extra = {}) => ({ run, args, env: vars, may: false, ...extra });
  const url = () => pathToFileURL(file).href;
  if (kind === 'windows') {
    return [one('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')], { env: { ...vars, RT_WALLPAPER: file } })];
  }
  if (kind === 'mac') {
    return [one('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'tell application "System Events" to tell every desktop to set picture to (item 1 of argv)', '-e', 'end run', file])];
  }
  if (kind === 'gnome') {
    const set = (key, may) => one('gsettings', ['set', 'org.gnome.desktop.background', key, url()], { may });
    return [set('picture-uri', false), set('picture-uri-dark', true)];       // the dark key is newer than some desktops
  }
  if (kind === 'cinnamon') return [one('gsettings', ['set', 'org.cinnamon.desktop.background', 'picture-uri', url()])];
  if (kind === 'mate') return [one('gsettings', ['set', 'org.mate.background', 'picture-filename', file])];
  if (kind === 'kde') return [one('plasma-apply-wallpaperimage', [file])];
  return null;
}

module.exports = { desktop, commands };
