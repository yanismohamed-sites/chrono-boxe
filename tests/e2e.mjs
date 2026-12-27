// Parcours réel dans Chromium sur public/ servi en local : npm run build && npm run e2e
// CAPTURES=/dossier pour enregistrer des images des écrans.
// PART=390, 1440, offline ou favoris pour ne lancer qu'une partie (elles peuvent tourner en même temps).
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright"

const ROOT = path.resolve("public")
const CAPTURES = process.env.CAPTURES
const PART = process.env.PART
if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true })

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain" }
let healthHits = 0
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://x")
  if (pathname === "/health") {
    healthHits++
    return res.writeHead(200, { "content-type": "text/plain" }).end("ok")
  }
  const file = path.join(ROOT, pathname === "/" ? "index.html" : pathname)
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file))
})
await new Promise((done) => server.listen(0, "127.0.0.1", done))
const BASE = `http://127.0.0.1:${server.address().port}/`

/* Espions : sons joués (par durée) et demandes d'écran allumé. */
function spies() {
  // Avance rapide : seule l'heure murale saute, les animations gardent leur propre horloge.
  const real = Date.now
  window.__skip = 0
  Date.now = () => real() + window.__skip
  window.__sounds = []
  window.__wake = []
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    const d = this.buffer?.duration ?? 0
    if (d > 0.1) window.__sounds.push(d > 2.5 ? "triple" : d > 1 ? "gong" : "claquettes")
    return start.apply(this, args)
  }
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request: async () => {
        window.__wake.push("demande")
        const lock = { released: false, release: async () => { lock.released = true; window.__wake.push("relâché") } }
        return lock
      },
    },
  })
}

/* Contrôle de l'écran affiché : débordement, contrastes, cibles, charte. */
function audit() {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const g = canvas.getContext("2d", { willReadFrequently: true })
  const rgba = (css) => {
    g.clearRect(0, 0, 1, 1)
    g.fillStyle = css
    g.fillRect(0, 0, 1, 1)
    const d = g.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  }
  const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1)
  const background = (el) => {
    const chain = []
    for (let e = el; e; e = e.parentElement) chain.unshift(e)
    let color = rgba(getComputedStyle(document.body).backgroundColor)
    for (const e of chain) {
      color = over(rgba(getComputedStyle(e).backgroundColor), color)
      // Pastille de sélection placée sous le texte d'un contrôle segmenté.
      if (e.tagName === "BUTTON")
        for (const s of e.querySelectorAll(":scope > span[aria-hidden]"))
          if (getComputedStyle(s).position === "absolute" && getComputedStyle(s).zIndex === "-10") color = over(rgba(getComputedStyle(s).backgroundColor), color)
    }
    return color
  }
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
  }
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }
  // Quand un panneau est ouvert, lui seul est contrôlé.
  const root = document.querySelector('[role="dialog"]') ?? document.querySelector("#app") ?? document.body
  const hidden = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.opacity === "0" || s.visibility === "hidden" || s.display === "none" || e.classList.contains("sr-only")) return true
    }
    return false
  }
  const out = { scrollX: document.documentElement.scrollWidth - innerWidth, problems: [], min: 99 }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const inputs = [...root.querySelectorAll("input")].filter((i) => !hidden(i))
  const texts = []
  for (let t = walker.nextNode(); t; t = walker.nextNode()) if (t.textContent.trim() && !hidden(t.parentElement)) texts.push([t.parentElement, t.textContent.trim(), t])
  for (const i of inputs) texts.push([i, i.value, null])
  for (const [el, text, node] of texts) {
    if (el.closest("noscript") || el.closest(":disabled")) continue
    if (node) {
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) if (box.left < -0.5 || box.right > innerWidth + 0.5) out.problems.push(`déborde : ${text}`)
    }
    const value = ratio(over(rgba(getComputedStyle(el).color), background(el)), background(el))
    out.min = Math.min(out.min, value)
    if (value < 4.5) out.problems.push(`contraste ${value.toFixed(2)} : ${text}`)
    if (/[·|]/.test(text)) out.problems.push(`séparateur : ${text}`)
  }
  for (const el of root.querySelectorAll("button, input, label")) {
    if (hidden(el) || el.getAttribute("role") === "switch" || el.hasAttribute("data-grabber")) continue
    const box = el.getBoundingClientRect()
    if (box.width < 43.5 || box.height < 43.5) out.problems.push(`petite cible : ${el.getAttribute("aria-label") ?? el.textContent} ${Math.round(box.width)}×${Math.round(box.height)}`)
  }
  const bordered = (e) => {
    const s = getComputedStyle(e)
    return ["Top", "Right", "Bottom", "Left"].some((d) => parseFloat(s[`border${d}Width`]) > 0 && rgba(s[`border${d}Color`])[3] > 0)
  }
  for (const el of root.querySelectorAll("*"))
    if (bordered(el)) for (let p = el.parentElement; p; p = p.parentElement) if (bordered(p)) { out.problems.push(`bordure imbriquée : ${el.tagName}`); break }
  out.min = Math.round(out.min * 100) / 100
  return out
}

/* Contour clavier de l'élément qui a le focus : au moins 3:1 contre le fond (WCAG 1.4.11). */
function focusRing() {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const g = canvas.getContext("2d", { willReadFrequently: true })
  const rgba = (css) => {
    g.clearRect(0, 0, 1, 1)
    g.fillStyle = css
    g.fillRect(0, 0, 1, 1)
    const d = g.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  }
  const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1)
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
  }
  const el = document.activeElement
  if (!el || el === document.body) return null
  const chain = []
  for (let e = el.parentElement; e; e = e.parentElement) chain.unshift(e)
  let back = rgba(getComputedStyle(document.body).backgroundColor)
  for (const e of chain) back = over(rgba(getComputedStyle(e).backgroundColor), back)
  const colors = []
  let native = false
  for (const pseudo of [null, "::after"]) {
    const s = getComputedStyle(el, pseudo)
    if (pseudo && s.content === "none") continue
    if (s.outlineStyle === "auto") native = true
    else if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2) colors.push(rgba(s.outlineColor))
    for (const layer of s.boxShadow.split(/,(?![^(]*\))/)) {
      const color = /(rgba?|oklab|oklch|color)\([^)]*\)/.exec(layer)?.[0]
      const spread = [...layer.replace(color, "").matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]))[3]
      if (color && spread >= 2 && !layer.includes("inset")) colors.push(rgba(color))
    }
  }
  const ratios = colors.map((c) => {
    const [x, y] = [lum(over(c, back)), lum(back)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  })
  const name = (el.getAttribute("aria-label") ?? el.innerText ?? el.tagName).replace(/\s+/g, " ").slice(0, 40)
  return { name, ratio: native ? 21 : Math.round(Math.max(0, ...ratios) * 100) / 100 }
}

/* Parcourt l'écran à la touche Tab et mesure chaque contour. */
async function focusAll(page, where) {
  const seen = new Map()
  // Un panneau prend le focus à l'ouverture : attendre, sinon la première touche part trop tôt.
  if (await page.locator("[role=dialog][data-state=open]").count())
    await page.waitForFunction(() => document.querySelector("[role=dialog][data-state=open]").contains(document.activeElement))
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab")
    await page.waitForTimeout(220)
    const ring = await page.evaluate(focusRing)
    if (!ring) continue
    if (seen.has(ring.name)) break
    seen.set(ring.name, ring.ratio)
  }
  assert.ok(seen.size > 0, `${where} : rien au clavier`)
  const weak = [...seen].filter(([, ratio]) => ratio < 3)
  assert.deepEqual(weak, [], `${where} : contour clavier trop faible`)
  return Math.min(...seen.values())
}

/* Le panneau prend le focus à l'image suivante : écrire avant coupait la fin du nom. */
async function nameFavorite(page, name) {
  await page.waitForFunction(() => document.querySelector("[role=dialog][data-state=open]")?.contains(document.activeElement))
  const field = page.getByRole("textbox", { name: "Nom du favori" })
  await field.fill(name)
  assert.equal(await field.inputValue(), name)
}

const AXE = path.resolve("node_modules/axe-core/axe.min.js")

/* axe : règles WCAG A et AA, plus 2.5.3 (le nom lu contient le texte visible), désactivée par défaut. */
async function axe(page) {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE })
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      rules: { "label-content-name-mismatch": { enabled: true } },
    })
    return result.violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)
  })
}

/* Le bouton principal d'un panneau doit se voir en entier dès l'ouverture, sans défiler. */
const SPARRING_TILES = [[/^Effort /, "Valider l’effort", "effort"], [/^Repos /, "Valider le repos", "repos"], [/^Rounds /, "Valider les rounds", "rounds"], [/^Préparation /, "Valider la préparation", "preparation"]]
const SPLIT_TILES = [[/^Effort /, "Valider l’effort", "effort"], [/^Repos /, "Valider le repos", "repos"], [/^Répétitions /, "Valider les répétitions", "repetitions"], [/^Pause globale /, "Valider la pause", "pause-globale"], [/^Séries /, "Valider les séries", "series"], [/^Préparation /, "Valider la préparation", "preparation"]]

async function panelsFit(page, tag, tiles = SPARRING_TILES) {
  for (const [tile, ok, slug] of tiles) {
    await page.getByRole("button", { name: tile }).click()
    const button = page.getByRole("button", { name: ok, exact: true })
    await button.waitFor()
    await page.waitForTimeout(700)
    const seen = await button.evaluate((el) => {
      const box = el.getBoundingClientRect()
      let scrolled = 0
      for (let e = el.parentElement; e; e = e.parentElement) scrolled += e.scrollTop
      return { bottom: Math.round(box.bottom), height: innerHeight, scrolled, hit: el.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 4)) }
    })
    assert.ok(seen.bottom <= seen.height && seen.scrolled === 0 && seen.hit, `${tag} : « ${ok} » coupé ${JSON.stringify(seen)}`)
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/valider-${slug}-${tag}.png` })
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "detached" })
  }
}

/* Marges latérales d'un bouton pleine largeur. */
async function margins(locator, where) {
  const [left, right] = await locator.evaluate((el) => [el.getBoundingClientRect().left, innerWidth - el.getBoundingClientRect().right])
  assert.ok(left >= 16 && right >= 16, `${where} : marges ${left} et ${right} px`)
}

/* Mentions légales : ouverture au clavier, contenu, fermeture par le lien de retour. */
async function legal(page, check, name) {
  const link = page.getByRole("link", { name: "Mentions légales" })
  const box = await link.boundingBox()
  const start = await page.getByRole("button", { name: "Lancer la séance" }).boundingBox()
  assert.ok(box.height >= 44 && box.y + box.height <= start.y, `${name} : lien entier au-dessus du bouton principal`)
  await link.focus()
  await page.keyboard.press("Enter")
  await page.getByRole("heading", { level: 1, name: "Mentions légales" }).waitFor()
  const text = await page.locator("main").innerText()
  for (const expected of [
    "Éditeur non professionnel, personne physique.",
    "Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Allemagne. Téléphone : +49 9831 505-0.",
    "Le contact administratif passe par l’hébergeur.",
    "uniquement sur cet appareil",
    "Aucun compte, aucun cookie, aucun suivi",
    "Le serveur peut conserver des journaux techniques de connexion.",
  ])
    assert.ok(text.includes(expected), `${name} : « ${expected} » absent`)
  assert.equal(/@|github|composents/i.test(await page.content()), false, "aucune adresse ni dépôt")
  assert.equal(await page.locator("script").count(), 0, "page sans script")
  await check(name)
  await page.getByRole("link", { name: "Retour au chrono" }).click()
  await page.getByRole("button", { name: "Lancer la séance" }).waitFor()
}

const browser = await chromium.launch()
const summary = []

const viewports = [{ width: 390, height: 844 }, { width: 1440, height: 900 }]
for (const viewport of viewports.filter((v) => !PART || PART === String(v.width))) {
  const tag = `${viewport.width}x${viewport.height}`
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500 })
  await context.addInitScript(spies)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  const external = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  page.on("pageerror", (e) => errors.push(e.message))
  context.on("request", (r) => !r.url().startsWith(BASE) && !/^(data|blob):/.test(r.url()) && external.push(r.url()))

  let lowest = 99
  const check = async (name) => {
    await page.waitForTimeout(450)
    const r = await page.evaluate(audit)
    lowest = Math.min(lowest, r.min)
    assert.equal(r.scrollX, 0, `${tag} ${name} : défilement horizontal`)
    assert.deepEqual([...new Set(r.problems)], [], `${tag} ${name}`)
    assert.deepEqual(await axe(page), [], `${tag} ${name} : axe`)
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${name}-${viewport.width}.png` })
  }
  const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" })
  const sounds = () => page.evaluate(() => window.__sounds)
  const tone = () => page.getByTestId("session").getAttribute("data-tone")
  // Saut jusqu'à 1 s avant la cible puis temps réel, pour que le signal tombe comme en vrai.
  const forward = async (ms) => {
    await page.evaluate((jump) => (window.__skip += jump), Math.max(0, ms - 1000))
    await page.waitForTimeout(Math.min(ms, 1000) + 200)
  }
  const hold = async (ms) => {
    await button("Maintenir pour arrêter").hover()
    await page.mouse.down()
    await page.waitForTimeout(ms)
    await page.mouse.up()
  }

  await page.goto(BASE)
  await page.evaluate(() => document.fonts.ready)

  /* Accueil */
  await page.getByRole("heading", { name: "Sparring" }).waitFor()
  assert.equal(await page.getByText("Durée totale 47 min").count(), 1)
  await check("accueil")
  await legal(page, check, "mentions")
  await page.getByRole("heading", { name: "Sparring" }).waitFor()
  await button("Séance suivante").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  assert.equal(await button("Effort 0:30").count(), 1)
  assert.equal(await page.locator("h2").evaluate((h) => h.scrollWidth <= h.clientWidth), true, "nom de séance entier")
  await check("libre")
  await button("Enregistrer en favori").click()
  assert.equal(await button("Supprimer le favori").count(), 0, "une séance fournie ne se supprime pas")
  assert.equal(await button("Enregistrer le nom").count(), 0, "une séance fournie ne se renomme pas")
  await button("Enregistrer le favori").click()
  await page.getByRole("heading", { name: "Favori 1" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("chrono-boxe")).presets.map((p) => p.name)), ["Sparring", "Fractionné libre", "Favori 1"])
  await button("Renommer ou supprimer").click()
  await button("Supprimer le favori").click()
  await button("Supprimer").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Séance précédente").click()
  await page.getByRole("heading", { name: "Sparring" }).waitFor()
  await button("Tester le son").click()
  assert.deepEqual(await sounds(), ["gong", "claquettes"])
  await check("accueil-son")

  /* Panneaux */
  await button("Effort 3:00").click()
  await check("panneau-effort")
  await button("Augmenter : Effort").click()
  const effort = page.getByRole("textbox", { name: "Effort, saisie au clavier" })
  assert.equal(await effort.inputValue(), "3:15")
  await effort.fill("130")
  await effort.press("Enter")
  assert.equal(await effort.inputValue(), "1:30")
  await button("2:00").click()
  await button("Valider l’effort").click()
  await button("Effort 2:00").waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })

  await button("Rounds 12").click()
  await page.getByRole("switch", { name: "Sans limite" }).click()
  await check("panneau-rounds")
  await button("Valider les rounds").click()
  assert.equal(await page.getByText("Durée sans limite").count(), 1)
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Rounds ∞").click()
  await button("3").click()
  await button("Valider les rounds").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })

  await button("Préparation 0:10").click()
  await check("panneau-preparation")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  assert.equal(await page.evaluate(() => document.activeElement?.innerText.replace(/\s+/g, " ")), "Préparation 0:10", "le focus revient à la tuile")

  /* Favoris */
  await button("Enregistrer en favori").click()
  await nameFavorite(page, "Sac lourd")
  await check("panneau-favori")
  await button("Enregistrer le favori").click()
  await page.getByRole("heading", { name: "Sac lourd" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Renommer ou supprimer").click()
  await nameFavorite(page, "Sac")
  await button("Enregistrer le nom").click()
  await page.getByRole("heading", { name: "Sac", exact: true }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Séance précédente").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  await button("Séance suivante").click()
  await page.reload()
  await page.getByRole("heading", { name: "Sac", exact: true }).waitFor()
  await button("Renommer ou supprimer").click()
  await button("Supprimer le favori").click()
  await check("favori-suppression")
  await button("Supprimer").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Séance précédente").click()
  await page.getByRole("heading", { name: "Sparring" }).waitFor()

  /* Séance : Sparring réglé sur 3 rounds de 2:00, repos 1:00, préparation 10 s */
  await page.evaluate(() => { window.__sounds.length = 0; window.__wake.length = 0 })
  await button("Lancer la séance").click()
  assert.equal(await tone(), "prep")
  await check("preparation")
  await margins(button("Maintenir pour arrêter"), `${tag} séance`)
  assert.equal(await page.evaluate(() => {
    const button = document.querySelector('[data-slot="hold-action-button"]')
    return button.querySelector("svg").getBoundingClientRect().top >= button.getBoundingClientRect().bottom
  }), true, "aucun remplissage visible avant l'appui")
  await forward(9_600)
  assert.equal(await tone(), "effort")
  assert.deepEqual(await sounds(), ["gong"])
  await check("effort")
  await button("Toucher pour mettre en pause").click()
  assert.equal(await tone(), "off")
  const frozen = await page.getByTestId("seconds").textContent()
  await forward(60_000)
  assert.equal(await page.getByTestId("seconds").textContent(), frozen, "le temps ne bouge pas en pause")
  assert.equal((await page.evaluate(() => window.__wake)).at(-1), "relâché")
  await check("pause")
  await button("Toucher pour reprendre").click()
  assert.equal(await tone(), "effort")
  assert.equal((await page.evaluate(() => window.__wake)).at(-1), "demande")
  // Clavier : la zone du chrono a le focus, Espace met en pause puis reprend.
  await page.waitForTimeout(500)
  await button("Toucher pour mettre en pause").focus()
  await page.keyboard.press("Space")
  assert.equal(await tone(), "off")
  await page.waitForTimeout(500)
  await page.keyboard.press("Enter")
  assert.equal(await tone(), "effort")

  const left = async () => {
    const minutes = (await page.getByTestId("minutes").count()) ? Number(await page.getByTestId("minutes").textContent()) : 0
    return minutes * 60 + Number(await page.getByTestId("seconds").textContent())
  }
  await forward(((await left()) - 9) * 1000)
  assert.equal(await tone(), "alert")
  assert.equal(await page.getByText("10 dernières secondes", { exact: true }).first().count(), 1)
  assert.equal((await sounds()).filter((s) => s === "claquettes").length, 1)
  await check("alerte")
  await forward((await left()) * 1000)
  assert.equal(await tone(), "rest")
  assert.equal((await sounds()).at(-1), "triple")
  await check("repos")

  /* Arrêt : un appui court ne fait rien, un appui maintenu arrête */
  await hold(250)
  assert.equal(await page.getByTestId("session").count(), 1, "appui court ignoré")
  await button("Maintenir pour arrêter").click()
  assert.equal(await page.getByTestId("session").count(), 1, "simple toucher ignoré")
  await hold(1500)
  await button("Lancer la séance").waitFor()
  await page.getByText("Séance enregistrée dans l’historique.").waitFor()

  /* Arrêt au clavier, sans rien enregistrer */
  await button("Lancer la séance").click()
  await button("Maintenir pour arrêter").focus()
  await page.keyboard.down("Enter")
  await page.waitForTimeout(1500)
  await page.keyboard.up("Enter")
  await button("Lancer la séance").waitFor()

  /* Séance menée au bout */
  await page.evaluate(() => { window.__sounds.length = 0 })
  await button("Lancer la séance").click()
  const startedAt = await page.evaluate(() => Date.now())
  // Chaque instant clé, visé depuis le départ pour ne pas cumuler de retard.
  for (const second of [10, 120, 130, 190, 300, 310, 370, 480, 490]) {
    await page.evaluate(([start, target]) => (window.__skip += target - (Date.now() - start)), [startedAt, second * 1000 - 700])
    await page.waitForTimeout(1100)
  }
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor()
  assert.deepEqual(await sounds(), ["gong", "claquettes", "triple", "gong", "claquettes", "triple", "gong", "claquettes", "triple"])
  await page.getByText("3 rounds en 8 min").waitFor()
  await check("terminee")
  await margins(button("Revenir à l’accueil"), `${tag} séance terminée`)
  await button("Revenir à l’accueil").click()

  /* Historique */
  await button("Historique").click()
  assert.equal(await page.getByRole("listitem").count(), 2)
  await check("historique")
  await page.getByRole("listitem").first().getByRole("button").click()
  await button("Supprimer cette séance").click()
  assert.equal(await page.getByRole("listitem").count(), 1)
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("chrono-boxe"))
    for (let i = 0; i < 9; i++) data.history.push({ ...data.history[0], id: `x${i}`, date: data.history[0].date - (i + 1) * 86_400_000 })
    localStorage.setItem("chrono-boxe", JSON.stringify(data))
  })
  await page.reload()
  await button("Historique").click()
  assert.equal(await page.getByRole("listitem").count(), 6)
  await button("Afficher plus").click()
  assert.equal(await page.getByRole("listitem").count(), 10)
  await button("Vider l’historique").click()
  const confirm = await button("Vider l’historique").boundingBox()
  assert.ok(confirm.y + confirm.height <= viewport.height, "la confirmation reste à l'écran")
  await check("historique-vider")
  await button("Vider l’historique").click()
  await page.getByText("Aucune séance enregistrée.").waitFor()
  await button("Retour à l’accueil").click()

  /* Sans limite et sans préparation */
  await button("Rounds 3").click()
  await page.getByRole("switch", { name: "Sans limite" }).click()
  await button("Valider les rounds").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Préparation 0:10").click()
  await button("0 s").click()
  await button("Valider la préparation").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.evaluate(() => { window.__sounds.length = 0 })
  await button("Lancer la séance").click()
  await page.waitForTimeout(200)
  assert.equal(await tone(), "effort")
  assert.deepEqual(await sounds(), ["gong"])
  await page.getByText("Round 1", { exact: true }).waitFor()

  /* Téléphone couché */
  if (viewport.width < 500) {
    await page.setViewportSize({ width: 844, height: 390 })
    await check("couche")
    await page.setViewportSize(viewport)
  }
  await hold(1500)
  await button("Lancer la séance").waitFor()

  /* Petit iPhone */
  if (viewport.width < 500) {
    await page.setViewportSize({ width: 375, height: 667 })
    await check("petit")
    await legal(page, check, "mentions-petit")
    await panelsFit(page, "375x667")
    await button("Lancer la séance").click()
    await check("petit-effort")
    await margins(button("Maintenir pour arrêter"), "375x667 séance")
    await hold(1500)
    await page.setViewportSize({ width: 390, height: 664 })
    await panelsFit(page, "390x664")
    await page.setViewportSize(viewport)
  }

  await panelsFit(page, tag)

  /* Fractionné : séries et pause globale */
  await page.getByRole("heading", { name: "Sparring" }).waitFor()
  assert.equal(await page.getByRole("button", { name: /^(Répétitions|Pause globale|Séries) / }).count(), 0, "Sparring reste à quatre réglages")
  await button("Séance suivante").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  for (const tile of ["Effort 0:30", "Repos 0:30", "Répétitions 4", "Pause globale 1:00", "Séries 3", "Préparation 0:10"]) await button(tile).waitFor()
  await page.getByText("Durée totale 12 min 30").waitFor()
  await check("series")
  /* Très petits écrans : la barre du haut tient en entier. */
  if (viewport.width < 500) {
    for (const width of [320, 330]) {
      await page.setViewportSize({ width, height: 568 })
      await check(`accueil-${width}`)
      for (const name of ["Historique", "Favoris", "Tester le son"]) {
        const cut = await button(name).evaluate((el) => ({ bar: el.parentElement.scrollWidth - el.parentElement.clientWidth, right: Math.ceil(el.getBoundingClientRect().right - innerWidth) }))
        assert.ok(cut.bar <= 0 && cut.right <= 0, `${width} px, ${name} : barre du haut coupée ${JSON.stringify(cut)}`)
      }
    }
    await page.setViewportSize(viewport)
  }
  const rings = [await focusAll(page, `${tag} accueil fractionné`)]
  const settle = async (tile, chip, ok) => {
    await button(tile).click()
    await button(chip).click()
    await button(ok).click()
    await page.getByRole("dialog").waitFor({ state: "detached" })
  }
  await button("Répétitions 4").click()
  await check("panneau-repetitions")
  rings.push(await focusAll(page, `${tag} panneau répétitions`))
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Pause globale 1:00").click()
  await check("panneau-pause-globale")
  rings.push(await focusAll(page, `${tag} panneau pause`))
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Séries 3").click()
  await check("panneau-series")
  rings.push(await focusAll(page, `${tag} panneau séries`))
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  if (viewport.width < 500)
    for (const [width, height] of [[375, 667], [390, 664]]) {
      await page.setViewportSize({ width, height })
      await check(`series-${width}x${height}`)
      const favori = await button("Enregistrer en favori").boundingBox()
      const lancer = await button("Lancer la séance").boundingBox()
      assert.ok(favori.y + favori.height <= lancer.y, `${width}x${height} : « Enregistrer en favori » visible sans défiler`)
      await panelsFit(page, `series-${width}x${height}`, SPLIT_TILES)
      await page.setViewportSize(viewport)
    }
  await panelsFit(page, `series-${tag}`, SPLIT_TILES)

  await settle("Répétitions 4", "2", "Valider les répétitions")
  await settle("Séries 3", "2", "Valider les séries")
  await page.getByText("Durée totale 4 min").waitFor()
  await button("Enregistrer en favori").click()
  await nameFavorite(page, "Fractions")
  await button("Enregistrer le favori").click()
  await page.getByRole("heading", { name: "Fractions" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.reload()
  await page.getByRole("heading", { name: "Fractions" }).waitFor()
  for (const tile of ["Répétitions 2", "Pause globale 1:00", "Séries 2"]) await button(tile).waitFor()
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("chrono-boxe")).presets.at(-1).config), { effort: 30, rest: 30, rounds: 2, prep: 10, reps: 2, pause: 60 })

  await page.evaluate(() => { window.__sounds.length = 0 })
  await button("Lancer la séance").click()
  const begun = await page.evaluate(() => Date.now())
  // Instants visés depuis le départ de la séance, arrêts du chrono décomptés.
  let held = 0
  const reach = async (second) => {
    await page.evaluate(([from, target]) => (window.__skip += Math.max(0, target - (Date.now() - from))), [begun + held, second * 1000 - 700])
    await page.waitForTimeout(1100)
  }
  const shows = async (...texts) => {
    for (const text of texts) assert.equal(await page.getByTestId("session").getByText(text, { exact: true }).isVisible(), true, `« ${text} » absent`)
  }
  await reach(10)
  await shows("Série 1 sur 2", "Effort 1 sur 2", "Effort", "Ensuite repos 0:30")
  await check("series-effort")
  rings.push(await focusAll(page, `${tag} séance effort`))
  await reach(40)
  await shows("Série 1 sur 2", "Effort 1 sur 2", "Repos", "Ensuite effort 0:30")
  await reach(70)
  await shows("Effort 2 sur 2", "Ensuite pause globale 1:00")
  await reach(100)
  await shows("Pause globale", "Série 1 sur 2 finie", "Ensuite série 2")
  assert.equal(await tone(), "rest")
  assert.equal((await sounds()).at(-1), "triple")
  const big = await page.getByTestId("seconds").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  assert.ok(big > 150, `chiffres géants : ${big} px`)
  const before = lowest
  lowest = 99
  await check("series-pause-globale")
  assert.ok(lowest >= 5.95, `contraste pendant la pause globale : ${lowest}`)
  lowest = Math.min(lowest, before)
  rings.push(await focusAll(page, `${tag} pause globale`))
  if (viewport.width < 500) {
    await page.setViewportSize({ width: 375, height: 667 })
    await check("series-pause-globale-petit")
    await page.setViewportSize({ width: 844, height: 390 })
    await check("series-pause-globale-couche")
    await page.setViewportSize(viewport)
  }
  // Arrêt du chrono au milieu de la pause globale.
  await button("Toucher pour mettre en pause").click()
  const stopped = await page.evaluate(() => Date.now())
  const remaining = async () => `${(await page.getByTestId("minutes").count()) ? await page.getByTestId("minutes").textContent() : "0"}:${await page.getByTestId("seconds").textContent()}`
  const kept = await remaining()
  await check("series-arret")
  rings.push(await focusAll(page, `${tag} chrono arrêté`))
  const soundsBefore = (await sounds()).length
  await page.evaluate(() => (window.__skip += 300_000))
  await page.waitForTimeout(300)
  assert.equal(await remaining(), kept, "la pause globale ne défile pas pendant l'arrêt")
  await button("Toucher pour reprendre").click()
  held = (await page.evaluate(() => Date.now())) - stopped
  await page.waitForTimeout(300)
  await shows("Pause globale", "Ensuite série 2")
  assert.equal((await sounds()).length, soundsBefore, "aucun son rejoué à la reprise")
  await reach(160)
  await shows("Série 2 sur 2", "Effort 1 sur 2")
  assert.equal((await sounds()).at(-1), "gong")
  await reach(190)
  await reach(220)
  await shows("Effort 2 sur 2", "Dernier effort")
  await reach(250)
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor()
  await page.getByText("4 efforts en 4 min").waitFor()
  assert.deepEqual((await sounds()).filter((s) => s !== "claquettes"), ["gong", "triple", "gong", "triple", "gong", "triple", "gong", "triple"])
  await check("series-terminee")
  rings.push(await focusAll(page, `${tag} terminée`))
  await button("Revenir à l’accueil").click()
  await button("Historique").click()
  await page.getByRole("listitem").first().getByText("4 efforts").waitFor()
  await check("series-historique")
  rings.push(await focusAll(page, `${tag} historique`))
  await button("Retour à l’accueil").click()

  /* Aucune pause globale, puis sans limite */
  await settle("Pause globale 1:00", "Aucune", "Valider la pause")
  await page.getByText("Durée totale 3 min 30").waitFor()
  await button("Séries 2").click()
  await page.getByRole("switch", { name: "Sans limite" }).click()
  await button("Valider les séries").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.getByText("Durée sans limite").waitFor()
  await button("Lancer la séance").click()
  await page.getByText("Série 1", { exact: true }).waitFor()
  await hold(1500)
  await button("Renommer ou supprimer").click()
  await page.getByRole("dialog").waitFor()
  rings.push(await focusAll(page, `${tag} panneau favori`))
  await button("Supprimer le favori").click()
  await button("Supprimer").click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  summary.push(`${tag} : séries et pause globale, contour clavier mini ${Math.min(...rings)}`)

  /* Menu Favoris : lister, choisir, renommer, supprimer */
  await button("Favoris").click()
  await page.getByRole("heading", { name: "Favoris", level: 1 }).waitFor()
  await page.getByText("Aucun favori.", { exact: false }).waitFor()
  await check("favoris-vide")
  await button("Retour à l’accueil").click()

  // Régler, enregistrer, recharger, retrouver dans le menu, rechoisir, renommer, supprimer.
  await settle("Pause globale 1:00", "2:00", "Valider la pause")
  await button("Enregistrer en favori").click()
  await nameFavorite(page, "Circuit")
  await button("Enregistrer le favori").click()
  await page.getByRole("heading", { name: "Circuit" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("chrono-boxe")))
  const made = (await stored()).presets.find((p) => p.name === "Circuit")
  assert.equal((await stored()).lastId, made.id, "le favori créé devient la séance affichée")
  await page.reload()
  await page.getByRole("heading", { name: "Circuit" }).waitFor()
  await button("Séance suivante").click()
  await page.getByRole("heading", { name: "Sparring" }).waitFor()
  await button("Favoris").click()
  const circuit = page.getByRole("list", { name: "Mes chronos" }).getByRole("listitem").filter({ hasText: "Circuit" })
  for (const text of ["Effort 0:30, repos 0:30", "2 séries de 2, pause 2:00", "Durée 5 min"]) await circuit.getByText(text, { exact: true }).waitFor()
  await circuit.getByRole("button", { name: /^Circuit/ }).click()
  await page.getByRole("heading", { name: "Circuit" }).waitFor()
  for (const tile of ["Effort 0:30", "Repos 0:30", "Répétitions 2", "Pause globale 2:00", "Séries 2"]) await button(tile).waitFor()
  assert.equal((await stored()).lastId, made.id)
  await button("Favoris").click()
  await button("Modifier Circuit").click()
  await nameFavorite(page, "Circuit court")
  await button("Enregistrer le nom").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.reload()
  await page.getByRole("heading", { name: "Circuit court" }).waitFor()
  await button("Favoris").click()
  await button("Modifier Circuit court").click()
  await button("Supprimer le favori").click()
  await button("Supprimer").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.getByText("Aucun favori.", { exact: false }).waitFor()
  await page.getByRole("button", { name: /^Fractionné libre/ }).click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  await settle("Pause globale 2:00", "1:00", "Valider la pause")
  for (const name of ["Cordes", "Sac à frappes très long"]) {
    // Un favori se crée depuis un chrono de base : repasser dessus après le premier.
    if (name !== "Cordes") await button("Séance suivante").click()
    await button("Enregistrer en favori").click()
    await nameFavorite(page, name)
    await button("Enregistrer le favori").click()
    await page.getByRole("heading", { name }).waitFor()
    await page.getByRole("dialog").waitFor({ state: "detached" })
  }
  await button("Favoris").click()
  const mine = page.getByRole("list", { name: "Mes chronos" }).getByRole("listitem")
  assert.equal(await mine.count(), 2)
  assert.equal(await page.getByRole("list", { name: "Chronos de base" }).getByRole("listitem").count(), 2)
  assert.equal(await page.getByRole("button", { name: /^Modifier (Sparring|Fractionné libre)$/ }).count(), 0)
  assert.equal(await page.locator("[aria-current=true]").count(), 1)
  assert.match(await mine.nth(1).innerText(), /Choisi/)
  const favoritesRings = [await focusAll(page, `${tag} favoris`)]
  await check("favoris-liste")
  if (viewport.width < 500)
    for (const [width, height] of [[320, 568], [375, 667], [390, 664]]) {
      await page.setViewportSize({ width, height })
      await check(`favoris-${width}x${height}`)
      await page.setViewportSize(viewport)
    }
  // La ligne entière choisit le chrono : toucher près de son bord.
  const row = await mine.nth(0).getByRole("button").first().boundingBox()
  await page.mouse.click(row.x + row.width - 6, row.y + row.height / 2)
  await page.getByRole("heading", { name: "Cordes" }).waitFor()
  await button("Favoris").click()
  const low = await mine.nth(0).getByRole("button").first().boundingBox()
  await page.mouse.click(low.x + low.width / 2, low.y + low.height - 4)
  await page.getByRole("heading", { name: "Cordes" }).waitFor()
  await page.reload()
  await page.getByRole("heading", { name: "Cordes" }).waitFor()
  await button("Favoris").click()
  await button("Modifier Sac à frappes très long").click()
  await page.getByRole("dialog").waitFor()
  assert.equal(await page.getByRole("dialog").count(), 1)
  favoritesRings.push(await focusAll(page, `${tag} favoris, modifier`))
  await check("favoris-modifier")
  if (viewport.width < 500)
    for (const [width, height] of [[375, 667], [390, 664]]) {
      await page.setViewportSize({ width, height })
      await check(`favoris-modifier-${width}x${height}`)
      const ok = await button("Enregistrer le nom").boundingBox()
      assert.ok(ok.y + ok.height <= height, `${width}x${height} : « Enregistrer le nom » visible sans défiler`)
      await page.setViewportSize(viewport)
    }
  await nameFavorite(page, "Sac")
  await button("Enregistrer le nom").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Modifier Sac").click()
  await button("Supprimer le favori").click()
  await button("Supprimer").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  assert.equal(await mine.count(), 1)
  assert.match(await mine.nth(0).innerText(), /Cordes[\s\S]*Choisi/, "supprimer un autre favori ne change pas le choix")
  await page.reload()
  await page.getByRole("heading", { name: "Cordes" }).waitFor()
  await button("Favoris").click()
  assert.equal(await mine.count(), 1)
  await button("Modifier Cordes").click()
  await button("Supprimer le favori").click()
  await button("Supprimer").click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await page.getByText("Aucun favori.", { exact: false }).waitFor()
  await page.getByRole("button", { name: /^Fractionné libre/ }).click()
  await page.getByRole("heading", { name: "Fractionné libre" }).waitFor()
  summary.push(`${tag} : menu Favoris, contour clavier mini ${Math.min(...favoritesRings)}`)

  const share = await page.locator('meta[property="og:image"]').getAttribute("content")
  assert.equal(share, "https://chrono-boxe.yanismohamed.dev/partage.png")
  assert.equal(await page.locator('meta[name="twitter:image"]').getAttribute("content"), share)
  const png = fs.readFileSync(path.join(ROOT, "partage.png"))
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630])

  assert.deepEqual(errors, [], `${tag} : erreurs console`)
  assert.deepEqual(external, [], `${tag} : requêtes externes`)
  summary.push(`${tag} : parcours complet, 0 erreur console, 0 requête externe, contraste mini ${lowest}`)
  await context.close()
}

/* Mentions légales lisibles sans JavaScript */
if (!PART || PART === "offline") {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(BASE)
  await page.getByRole("link", { name: "Mentions légales" }).click()
  await page.getByText("Hetzner Online GmbH").waitFor()
  await page.getByRole("link", { name: "Retour au chrono" }).click()
  await page.getByRole("heading", { level: 1, name: "Chrono boxe" }).waitFor()
  summary.push("sans JavaScript : mentions ouvertes puis fermées")
  await context.close()
}

/* Hors ligne et /health */
if (!PART || PART === "offline") {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto(BASE)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  const before = healthHits
  for (let i = 0; i < 2; i++) assert.equal(await page.evaluate(() => fetch("/health").then((r) => r.text())), "ok")
  assert.equal(healthHits, before + 2, "/health vient toujours du serveur")
  const cached = await page.evaluate(async () => {
    const urls = []
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) urls.push(new URL(r.url).pathname)
    return urls.sort()
  })
  assert.equal(cached.some((u) => u.includes("health")), false)
  assert.ok(cached.includes("/") && cached.includes("/app.js") && cached.includes("/fonts/inter.woff2"))

  await context.setOffline(true)
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  await page.reload()
  await page.getByRole("button", { name: "Lancer la séance" }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.evaluate(() => document.fonts.check('800 40px "Barlow Condensed"')), true)
  assert.equal(await page.evaluate(() => fetch("/health").then((r) => r.status, () => "hors ligne")), "hors ligne")
  await page.getByRole("link", { name: "Mentions légales" }).click()
  await page.getByText("Hetzner Online GmbH").waitFor()
  await page.getByRole("link", { name: "Retour au chrono" }).click()
  await page.getByRole("button", { name: "Lancer la séance" }).waitFor()
  summary.push(`hors ligne : ${cached.length} fichiers gardés, rechargement sans serveur réussi, /health jamais intercepté`)
  await context.close()
}

/* Favoris : fermeture complète du navigateur, onglet resté ouvert, copie de secours, stockage bloqué */
if (!PART || PART === "favoris") {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "chrono-profil-"))
  const errors = []
  const launch = async () => {
    const context = await chromium.launchPersistentContext(profile, { viewport: { width: 390, height: 844 }, hasTouch: true })
    context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)))
    context.on("console", (m) => m.type() === "error" && errors.push(m.text()))
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(BASE)
    return { context, page }
  }
  const heading = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor()
  const click = (page, name) => page.getByRole("button", { name, exact: true }).click()
  const favorite = async (page, name) => {
    await click(page, "Enregistrer en favori")
    await nameFavorite(page, name)
    await click(page, "Enregistrer le favori")
    await heading(page, name)
    await page.getByRole("dialog").waitFor({ state: "detached" })
  }

  let { context, page } = await launch()
  await click(page, "Séance suivante")
  await click(page, "Pause globale 1:00")
  await click(page, "2:00")
  await click(page, "Valider la pause")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await favorite(page, "Salle")
  // Écrit tout de suite, sans attendre la fermeture.
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("chrono-boxe")).presets.at(-1).name), "Salle")
  await context.close()

  ;({ context, page } = await launch())
  await heading(page, "Salle")
  await page.getByRole("button", { name: "Pause globale 2:00" }).waitFor()

  // Un second onglet ajoute un favori : le premier, resté ouvert, ne doit pas l'effacer.
  const other = await context.newPage()
  await other.goto(BASE)
  await heading(other, "Salle")
  await click(other, "Séance suivante")
  await heading(other, "Sparring")
  await favorite(other, "Autre onglet")
  await click(page, "Séance précédente")
  const names = () => page.evaluate(() => JSON.parse(localStorage.getItem("chrono-boxe")).presets.map((p) => p.name))
  assert.deepEqual(await names(), ["Sparring", "Fractionné libre", "Salle", "Autre onglet"])
  await heading(page, "Fractionné libre")
  await click(page, "Séance suivante")
  await other.close()
  await page.close()

  // Onglet fermé puis rouvert dans le même navigateur.
  page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(BASE)
  await heading(page, "Salle")

  // Données principales effacées : la copie de secours les rend, favori choisi compris.
  await page.waitForTimeout(400)
  await page.evaluate(() => localStorage.removeItem("chrono-boxe"))
  await page.reload()
  await heading(page, "Salle")
  assert.deepEqual(await names(), ["Sparring", "Fractionné libre", "Salle", "Autre onglet"])
  // Un favori supprimé ne revient pas.
  await click(page, "Renommer ou supprimer")
  await click(page, "Supprimer le favori")
  await click(page, "Supprimer")
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await context.close()
  ;({ context, page } = await launch())
  assert.deepEqual(await names(), ["Sparring", "Fractionné libre", "Autre onglet"])
  await context.close()
  fs.rmSync(profile, { recursive: true, force: true })

  // Données de la version en ligne avant cette évolution.
  const old = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await old.addInitScript(() => {
    if (!sessionStorage.getItem("semis")) {
      sessionStorage.setItem("semis", "1")
      localStorage.setItem("chrono-boxe", JSON.stringify({ version: 1, lastId: "abc", presets: [{ id: "libre", name: "Fractionné libre", config: { effort: 30, rest: 30, rounds: 10, prep: 10 } }, { id: "abc", name: "Ancien", config: { effort: 90, rest: 30, rounds: 5, prep: 0 } }], history: [{ id: "h", name: "Ancien", date: 1700000000000, durationMs: 570000, rounds: 5, planned: 5 }] }))
    }
  })
  page = await old.newPage()
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(BASE)
  await heading(page, "Ancien")
  for (const tile of ["Effort 1:30", "Repos 0:30", "Répétitions 1", "Pause globale 0:00", "Séries 5"]) await page.getByRole("button", { name: tile }).waitFor()
  await page.getByText("Durée totale 9 min 30").waitFor()
  await click(page, "Historique")
  await page.getByText("5 rounds").waitFor()
  // Copie de secours faite dès la première ouverture, sans aucun changement.
  await page.evaluate(() => localStorage.removeItem("chrono-boxe"))
  await page.reload()
  await heading(page, "Ancien")
  await old.close()

  // Liste longue : une première page, puis « Afficher plus » ; le chrono choisi reste visible.
  const many = await browser.newContext({ viewport: { width: 390, height: 844 } })
  page = await many.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(BASE)
  const seed = (lastId) => page.evaluate((lastId) => {
    const presets = Array.from({ length: 14 }, (_, i) => ({ id: `f${i + 1}`, name: `Chrono ${i + 1}`, config: { effort: 30, rest: 30, rounds: 5, prep: 0 } }))
    localStorage.setItem("chrono-boxe", JSON.stringify({ version: 1, lastId, presets, history: [] }))
  }, lastId)
  const rows = page.getByRole("list", { name: "Mes chronos" }).getByRole("listitem")
  await seed("sparring")
  await page.reload()
  await click(page, "Favoris")
  await rows.first().waitFor()
  assert.equal(await rows.count(), 6)
  await click(page, "Afficher plus")
  assert.equal(await rows.count(), 12)
  await click(page, "Afficher plus")
  assert.equal(await rows.count(), 14)
  assert.equal(await page.getByRole("button", { name: "Afficher plus" }).count(), 0)
  await seed("f9")
  await page.reload()
  await click(page, "Favoris")
  await rows.first().waitFor()
  assert.equal(await rows.count(), 9)
  assert.match(await rows.nth(8).innerText(), /Chrono 9[\s\S]*Choisi/)
  await many.close()

  // Stockage bloqué : tout reste utilisable, et c'est dit.
  const blocked = await browser.newContext({ viewport: { width: 375, height: 667 } })
  await blocked.addInitScript(() => {
    const refuse = () => { throw new DOMException("refusé", "SecurityError") }
    Object.defineProperty(window, "localStorage", { configurable: true, get: refuse })
    Object.defineProperty(window, "indexedDB", { configurable: true, get: refuse })
    Object.defineProperty(navigator, "storage", { configurable: true, value: undefined })
  })
  page = await blocked.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(BASE)
  await page.getByText("Stockage bloqué : rien ne sera gardé.").waitFor()
  await click(page, "Séance suivante")
  await favorite(page, "Passager")
  await page.getByText("Enregistrement impossible sur cet appareil.").waitFor()
  await click(page, "Lancer la séance")
  await page.getByTestId("session").waitFor()
  if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/stockage-bloque-seance.png` })
  await blocked.close()

  assert.deepEqual(errors, [], "favoris : erreurs console")
  summary.push("favoris : gardés après fermeture complète et onglet rouvert, pas écrasés par un onglet resté ouvert, repris de la copie de secours, données d'avant intactes, stockage bloqué sans plantage")
}

await browser.close()
if (server.listening) server.close()
console.log(summary.join("\n"))
