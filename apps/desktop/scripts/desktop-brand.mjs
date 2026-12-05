/** Read a distribution's product identity for the build (tsdown define, electron-builder). */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { valid } from 'semver'

/** Upstream's identity; the same values as `DEFAULT_DESKTOP_BRAND` in `src/brand.ts`. */
export const DEFAULT_DESKTOP_BRAND = Object.freeze({
  productName: 'DeepSeek Harness',
  displayName: Object.freeze({ en: 'DeepSeek Harness', zh: 'DeepSeek Harness' }),
  protocolScheme: 'dsh',
  homeDirName: '.dsh',
  artifactPrefix: 'deepseek-harness',
})

/** Application-origin path of a delegated welcome page: absolute, no segment starting with a dot, no query. */
const WELCOME_PAGE = /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/?)*$/u
/** Host `/api` RPC method of a delegated welcome gate, in Connection's `segment/segment` grammar. */
const WELCOME_GATE = /^[A-Za-z0-9_$.-]+(?:\/[A-Za-z0-9_$.-]+)+$/u

/** Unscoped lowercase package name: electron-builder derives the updater cache directory from it without sanitizing. */
const PACKAGE_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/u

/** userData path relative to the application-data directory: 1–4 plain segments joined by `/`. */
const USER_DATA_DIR = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}(?:\/[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}){0,3}$/u

/** Installer artwork `prepare-windows-installer.ps1` converts; a brand's `installerAssets` must hold every one. */
export const INSTALLER_ASSETS = Object.freeze(['brand', 'brand-2x', 'brand-dark', 'brand-dark-2x', 'uninstaller-sidebar'])

const PATTERNS = {
  productName: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/u,
  protocolScheme: /^[a-z][a-z0-9+.-]{1,31}$/u,
  homeDirName: /^\.?[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u,
  artifactPrefix: /^[a-z0-9][a-z0-9._-]{0,63}$/u,
}

/**
 * The brand this build uses: DSH_DESKTOP_BRAND_FILE when set, upstream's otherwise.
 * The file is JSON with every `DesktopBrand` field, plus optional `icons.windows` /
 * `icons.macos` (PNG paths relative to the file), `icons.windowsTray` (multi-size ICO replacing
 * `resources/tray-windows.ico`), `installerAssets` (directory replacing `installer/assets`, holding
 * every {@link INSTALLER_ASSETS} PNG), `shortcutName`, and `welcome`
 * (`page`: application-origin path the welcome window loads; `gate`: Host `/api` RPC
 * method answering whether the welcome entry is required; see `src/welcome-delegate.ts`),
 * `cliCommandMenu` (`false` keeps the command-line manager out of installed builds' menu),
 * `userDataDir` (Electron userData relative to the application-data directory, 1–4 `/`-separated segments),
 * `companyName` (packaged manifest `author.name`, which supplies the Windows executable company name and installer publisher),
 * `description` (packaged manifest `description`, which supplies the Windows executable file description),
 * and `packageName` (packaged manifest `name`, which names the updater cache `%LOCALAPPDATA%\<packageName>-updater`;
 * upstream's `@deepseek-ai/dsh-desktop` otherwise, shared by every distribution that keeps it).
 * DSH_DESKTOP_DISPLAY_VERSION, a semantic version, becomes the brand's displayed `version`.
 * @param {NodeJS.ProcessEnv} env - build environment.
 * @returns {{ brand: import('../src/brand.ts').DesktopBrand, icons: { windows?: string, macos?: string, windowsTray?: string }, installerAssets?: string, shortcutName?: string, companyName?: string, description?: string, welcome?: import('../src/welcome-delegate.ts').DesktopWelcomeDelegate, packageName?: string }}
 */
export function readDesktopBrand(env = process.env) {
  const file = env.DSH_DESKTOP_BRAND_FILE?.trim()
  if (!file) return { brand: DEFAULT_DESKTOP_BRAND, icons: {} }
  const path = resolve(file)
  const value = JSON.parse(readFileSync(path, 'utf8'))
  const fail = reason => new Error(`desktop brand: ${path}: ${reason}`)
  const beside = file => isAbsolute(file) ? file : resolve(dirname(path), file)
  for (const [field, pattern] of Object.entries(PATTERNS)) {
    if (typeof value?.[field] !== 'string' || !pattern.test(value[field])) throw fail(`${field} must match ${pattern}`)
  }
  for (const locale of ['en', 'zh']) {
    if (typeof value.displayName?.[locale] !== 'string' || value.displayName[locale].trim() === '') {
      throw fail(`displayName.${locale} must be a non-empty string`)
    }
  }
  for (const field of ['shortcutName', 'companyName', 'description']) {
    if (value[field] !== undefined && (typeof value[field] !== 'string' || value[field].trim() === '')) {
      throw fail(`${field} must be a non-empty string`)
    }
  }
  const icons = {}
  for (const platform of ['windows', 'macos']) {
    const icon = value.icons?.[platform]
    if (icon === undefined) continue
    if (typeof icon !== 'string' || !icon.endsWith('.png')) throw fail(`icons.${platform} must be a PNG path`)
    icons[platform] = beside(icon)
  }
  const tray = value.icons?.windowsTray
  if (tray !== undefined) {
    if (typeof tray !== 'string' || !tray.endsWith('.ico')) throw fail('icons.windowsTray must be an ICO path')
    icons.windowsTray = beside(tray)
  }
  let installerAssets
  if (value.installerAssets !== undefined) {
    if (typeof value.installerAssets !== 'string' || value.installerAssets.trim() === '') throw fail('installerAssets must be a directory path')
    installerAssets = beside(value.installerAssets)
    const missing = INSTALLER_ASSETS.filter(asset => !existsSync(resolve(installerAssets, `${asset}.png`)))
    if (missing.length > 0) throw fail(`installerAssets lacks ${missing.map(asset => `${asset}.png`).join(', ')}`)
  }
  let welcome
  if (value.welcome !== undefined) {
    const { page, gate } = value.welcome ?? {}
    if (typeof page !== 'string' || !WELCOME_PAGE.test(page)) throw fail(`welcome.page must be an absolute application path matching ${WELCOME_PAGE}`)
    if (typeof gate !== 'string' || !WELCOME_GATE.test(gate)) throw fail(`welcome.gate must be an /api RPC method matching ${WELCOME_GATE}`)
    welcome = Object.freeze({ page, gate })
  }
  if (value.cliCommandMenu !== undefined && typeof value.cliCommandMenu !== 'boolean') throw fail('cliCommandMenu must be a boolean')
  if (value.devToolsMenu !== undefined && typeof value.devToolsMenu !== 'boolean') throw fail('devToolsMenu must be a boolean')
  if (value.userDataDir !== undefined && (typeof value.userDataDir !== 'string' || !USER_DATA_DIR.test(value.userDataDir)
    || value.userDataDir.split('/').some(segment => segment.endsWith('.') || segment.endsWith(' ')))) {
    throw fail(`userDataDir must match ${USER_DATA_DIR} with no segment ending in a dot or space`)
  }
  if (value.packageName !== undefined && (typeof value.packageName !== 'string' || !PACKAGE_NAME.test(value.packageName))) {
    throw fail(`packageName must match ${PACKAGE_NAME}`)
  }
  const version = env.DSH_DESKTOP_DISPLAY_VERSION?.trim()
  if (version && valid(version) === null) throw new Error('desktop brand: DSH_DESKTOP_DISPLAY_VERSION must be a semantic version')
  const brand = Object.freeze({
    productName: value.productName,
    displayName: Object.freeze({ en: value.displayName.en, zh: value.displayName.zh }),
    protocolScheme: value.protocolScheme,
    homeDirName: value.homeDirName,
    artifactPrefix: value.artifactPrefix,
    ...(version ? { version } : {}),
    ...(value.cliCommandMenu === undefined ? {} : { cliCommandMenu: value.cliCommandMenu }),
    ...(value.devToolsMenu === undefined ? {} : { devToolsMenu: value.devToolsMenu }),
    ...(value.userDataDir === undefined ? {} : { userDataDir: value.userDataDir }),
  })
  return {
    brand,
    icons,
    ...(installerAssets === undefined ? {} : { installerAssets }),
    ...(value.shortcutName === undefined ? {} : { shortcutName: value.shortcutName }),
    ...(value.companyName === undefined ? {} : { companyName: value.companyName }),
    ...(value.description === undefined ? {} : { description: value.description }),
    ...(welcome === undefined ? {} : { welcome }),
    ...(value.packageName === undefined ? {} : { packageName: value.packageName }),
  }
}

/**
 * Environment that points an unpackaged run at the brand's Windows icons; `scripts/dev.ts` passes it to Electron.
 * Packaged runs ignore it and read the copies electron-builder places in `process.resourcesPath`.
 * @param {NodeJS.ProcessEnv} env - build environment.
 * @returns {{ DSH_DESKTOP_DEV_ICON?: string, DSH_DESKTOP_DEV_TRAY_ICON?: string }} one variable per icon the brand replaces.
 */
export function developmentIconEnvironment(env = process.env) {
  const { icons } = readDesktopBrand(env)
  return {
    ...(icons.windows === undefined ? {} : { DSH_DESKTOP_DEV_ICON: icons.windows }),
    ...(icons.windowsTray === undefined ? {} : { DSH_DESKTOP_DEV_TRAY_ICON: icons.windowsTray }),
  }
}
