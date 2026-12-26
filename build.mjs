// Construit public/ à partir de src/ et static/. Même entrée, mêmes octets.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import { build } from "esbuild"

const OUT = "public"
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(`${OUT}/fonts`, { recursive: true })

await build({
  entryPoints: ["src/main.tsx"],
  outfile: `${OUT}/app.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: ["safari16"],
  jsx: "automatic",
  legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
})
execFileSync("node_modules/.bin/tailwindcss", ["-i", "src/styles.css", "-o", `${OUT}/app.css`, "--minify"], {
  stdio: ["ignore", "ignore", "inherit"],
})

const copy = (from, to) => fs.copyFileSync(from, `${OUT}/${to}`)
for (const file of ["index.html", "mentions-legales.html", "manifest.webmanifest"]) copy(`static/${file}`, file)
for (const file of ["apple-touch-icon.png", "icon-192.png", "icon-512.png", "partage.png"]) copy(`static/icons/${file}`, file)
copy("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", "fonts/inter.woff2")
copy("node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2", "fonts/barlow-condensed-800.woff2")
copy("node_modules/@fontsource-variable/inter/LICENSE", "fonts/inter-licence.txt")
copy("node_modules/@fontsource/barlow-condensed/LICENSE", "fonts/barlow-condensed-licence.txt")

// Service worker : la version change dès qu'un fichier gardé hors ligne change.
const files = fs
  .readdirSync(OUT, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/^public\//, ""))
  // L'image de partage et les licences ne servent pas hors ligne.
  .filter((file) => !file.endsWith(".txt") && file !== "partage.png")
  .sort()
const hash = createHash("sha256")
for (const file of files) hash.update(file).update(fs.readFileSync(`${OUT}/${file}`))
const template = fs.readFileSync("static/sw.js", "utf8")
hash.update(template)
fs.writeFileSync(
  `${OUT}/sw.js`,
  template
    .replace("__VERSION__", hash.digest("hex").slice(0, 12))
    .replace("__FILES__", JSON.stringify(files.map((file) => (file === "index.html" ? "./" : `./${file}`))))
)
