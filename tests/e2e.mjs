// Parcours réel dans Chromium sur public/ servi en local : npm run build && npm run e2e
// CAPTURES=/dossier pour enregistrer des images des écrans.
// PART=390, 1440 ou offline pour ne lancer qu'une partie (les trois peuvent tourner en même temps).
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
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
async function panelsFit(page, tag) {
  const tiles = [[/^Effort /, "Valider l’effort", "effort"], [/^Repos /, "Valider le repos", "repos"], [/^Rounds /, "Valider les rounds", "rounds"], [/^Préparation /, "Valider la préparation", "preparation"]]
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
  await page.getByRole("textbox", { name: "Nom du favori" }).fill("Sac lourd")
  await check("panneau-favori")
  await button("Enregistrer le favori").click()
  await page.getByRole("heading", { name: "Sac lourd" }).waitFor()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await button("Renommer ou supprimer").click()
  await page.getByRole("textbox", { name: "Nom du favori" }).fill("Sac")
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

await browser.close()
if (server.listening) server.close()
console.log(summary.join("\n"))
