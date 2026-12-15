// Packs the built theme into komari-theme-winter-trio.zip, ready to upload
// in Komari's "Settings -> Theme Management" panel:
//   komari-theme.json
//   preview.png
//   LICENSE
//   THIRD_PARTY_NOTICES.md
//   dist/...
//
// Uses a pure Node.js ZIP writer with POSIX forward slashes (`/`) so Go's
// archive/zip on Linux unpacks every entry cleanly regardless of build OS.
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { deflateRawSync } from "node:zlib"

const root = join(import.meta.dirname, "..")
const MiB = 1024 * 1024

const fail = (why) => {
  console.error(`✗ ${why}`)
  process.exit(1)
}

const theme = JSON.parse(readFileSync(join(root, "komari-theme.json"), "utf8"))
for (const key of ["name", "short", "description", "version", "author", "url"]) {
  if (typeof theme[key] !== "string") fail(`komari-theme.json: ${key} 要是字符串`)
}
if (!theme.name || !/^[A-Za-z0-9_-]+$/.test(theme.short)) {
  fail("komari-theme.json: name 不能为空，short 限字母、数字、- 和 _")
}
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
if (pkg.version !== theme.version) {
  fail(`版本不一致：package.json ${pkg.version}，komari-theme.json ${theme.version}`)
}

const files = []
const walk = (dir) => {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) walk(rel)
    else if (entry.isFile()) files.push(rel)
    else fail(`${rel} 不是普通文件`)
  }
}

try {
  statSync(join(root, "dist/index.html"))
} catch {
  fail("没有 dist/index.html，先运行 npm run build")
}
walk("dist")
for (const name of ["komari-theme.json", "preview.png", "LICENSE", "THIRD_PARTY_NOTICES.md"]) {
  if (!statSync(join(root, name), { throwIfNoEntry: false })?.isFile()) {
    fail(`缺少发行文件或不是普通文件：${name}`)
  }
  files.push(name)
}

// Standard IEEE 802.3 CRC-32
const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  crcTable[i] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const localParts = []
const centralParts = []
let offset = 0
let unpacked = 0

for (const rel of files) {
  const raw = readFileSync(join(root, rel))
  unpacked += raw.length
  const compressed = deflateRawSync(raw, { level: 9 })
  const useDeflate = compressed.length < raw.length
  const data = useDeflate ? compressed : raw
  const method = useDeflate ? 8 : 0
  const crc = crc32(raw)
  const nameBuf = Buffer.from(rel, "utf8")

  // Local file header (30 bytes + filename)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4) // version needed
  local.writeUInt16LE(0x0800, 6) // UTF-8 flag
  local.writeUInt16LE(method, 8)
  local.writeUInt16LE(0, 10)
  local.writeUInt16LE(0, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(raw.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)

  localParts.push(local, nameBuf, data)

  // Central directory header (46 bytes + filename)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0x0800, 8)
  central.writeUInt16LE(method, 10)
  central.writeUInt16LE(0, 12)
  central.writeUInt16LE(0, 14)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(raw.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt16LE(0, 30)
  central.writeUInt16LE(0, 32)
  central.writeUInt16LE(0, 34)
  central.writeUInt16LE(0, 36)
  central.writeUInt32LE(0, 38)
  central.writeUInt32LE(offset, 42)

  centralParts.push(central, nameBuf)
  offset += local.length + nameBuf.length + data.length
}

const centralSize = centralParts.reduce((n, b) => n + b.length, 0)
const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(0, 4)
eocd.writeUInt16LE(0, 6)
eocd.writeUInt16LE(files.length, 8)
eocd.writeUInt16LE(files.length, 10)
eocd.writeUInt32LE(centralSize, 12)
eocd.writeUInt32LE(offset, 16)
eocd.writeUInt16LE(0, 20)

const zipBuf = Buffer.concat([...localParts, ...centralParts, eocd])
const outName = `komari-theme-${theme.short}.zip`
writeFileSync(join(root, outName), zipBuf)

const sha256 = createHash("sha256").update(zipBuf).digest("hex")
writeFileSync(join(root, `${outName}.sha256`), `${sha256}  ${outName}\n`)

console.log(`${outName}  ${theme.name} ${theme.version}`)
console.log(`  ${files.length} 个文件，解压后 ${(unpacked / MiB).toFixed(2)} MiB，压缩后 ${(zipBuf.length / MiB).toFixed(2)} MiB`)
console.log(`  sha256 ${sha256}`)
