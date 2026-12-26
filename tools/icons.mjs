// Dessine les icônes de l'écran d'accueil et l'image de partage (à relancer seulement si elles changent).
import fs from "node:fs"
import { chromium } from "playwright"

const font = fs.readFileSync("node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2").toString("base64")
const css = fs.readFileSync("src/styles.css", "utf8")
const token = (name) => new RegExp(`--${name}: ([^;]+);`).exec(css)[1]

fs.mkdirSync("static/icons", { recursive: true })
const browser = await chromium.launch()
for (const [file, size] of [["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  // Tout tient dans le cercle central : l'icône supporte aussi le découpage « maskable ».
  await page.setContent(`<style>
    @font-face { font-family: B; src: url(data:font/woff2;base64,${font}) }
    body { margin: 0; height: 100vh; display: grid; place-items: center; background: ${token("effort")}; color: ${token("ink")} }
    span { font: ${size * 0.46}px/1 B; font-variant-numeric: tabular-nums }
  </style><span>3:00</span>`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `static/icons/${file}` })
  await page.close()
}
const share = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await share.setContent(`<style>
  @font-face { font-family: B; src: url(data:font/woff2;base64,${font}) }
  body { margin: 0; height: 100vh; display: grid; place-content: center; justify-items: center; background: ${token("effort")}; color: ${token("ink")}; font-family: B }
  b { font-size: 360px; line-height: 0.9; font-variant-numeric: tabular-nums }
  span { font-size: 96px; line-height: 1 }
</style><b>3:00</b><span>Chrono boxe</span>`)
await share.evaluate(() => document.fonts.ready)
await share.screenshot({ path: "static/icons/partage.png" })
await browser.close()
