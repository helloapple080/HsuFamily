// 先在 frontend 依鎖檔安裝，再執行 node scripts/archive/runtime.mjs /專案外/新版本
// 只建置同平台 Node 執行目錄；不複製站點設定、金鑰、Node 或外部工具，不切換排程。
import { constants, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const frontend = realpathSync(resolve(import.meta.dirname, '../..'))
const project = dirname(frontend)
const modules = join(frontend, 'node_modules')
const store = join(modules, '.pnpm')

// 目前鎖檔的備份相依各只有一個版本。扁平複製可移機，不連回開發目錄。
// 若將來同名套件出現不同版本或 peer 組合，先停下，不自行挑選。
function packages() {
  if (!readFileSync(join(frontend, 'pnpm-lock.yaml')).equals(readFileSync(join(store, 'lock.yaml')))) {
    throw new Error('請先按鎖檔安裝套件')
  }
  const sources = new Map()
  function visit(parent, name) {
    const source = realpathSync(join(parent, name))
    const base = resolve(source, name.startsWith('@') ? '../..' : '..')
    if (dirname(dirname(base)) !== store || basename(base) !== 'node_modules' || join(base, name) !== source) {
      throw new Error('套件不在本機 pnpm 目錄')
    }
    if (sources.has(name)) {
      if (sources.get(name) !== source) throw new Error('套件版本不一致')
      return
    }
    const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    if (manifest.name !== name) throw new Error('套件名稱不一致')
    sources.set(name, source)
    for (const dep of Object.keys(manifest.dependencies ?? {})) visit(base, dep)
    // Wrangler 載入時即解析 workerd 原生檔。保留已安裝的平台相依，不只複製 JS。
    for (const dep of Object.keys(manifest.optionalDependencies ?? {})) {
      if (existsSync(join(base, dep))) visit(base, dep)
    }
  }
  for (const name of ['wrangler', 'sharp', 'jose', 'zod', 'typescript']) visit(modules, name)
  return sources
}

function copy(source, target, name) {
  cpSync(source, target, {
    recursive: true, force: false, errorOnExist: true, mode: constants.COPYFILE_FICLONE,
    filter(path) {
      if (basename(path) === 'node_modules') return false
      if (lstatSync(path).isSymbolicLink()) throw new Error('來源不可包含外部連結')
      // CLI 只使用 TypeScript 的 JSONC 解析器，不需要編譯器命令、語系及型別定義。
      if (name === 'typescript') {
        return ['', 'package.json', 'lib', 'lib/typescript.js', 'LICENSE.txt', 'ThirdPartyNoticeText.txt']
          .includes(relative(source, path))
      }
      return true
    },
  })
}

function build(destination) {
  if (!destination || !isAbsolute(destination)) throw new Error('請指定專案外的新目錄絕對路徑')
  const root = join(realpathSync(dirname(destination)), basename(destination))
  if (root === project || root.startsWith(project + sep) || existsSync(root)) {
    throw new Error('只可安裝到專案外尚不存在的新目錄')
  }
  const sources = packages()
  mkdirSync(root, { mode: 0o700 })
  const app = join(root, 'frontend')
  for (const [name, source] of sources) copy(source, join(app, 'node_modules', name), name)
  copy(join(frontend, 'scripts/free-profile.mjs'), join(app, 'scripts/free-profile.mjs'))
  for (const file of readdirSync(import.meta.dirname)) {
    if (file.endsWith('.mjs') && !file.endsWith('.test.mjs')) {
      copy(join(import.meta.dirname, file), join(app, 'scripts/archive', file))
    }
  }
}

try {
  process.umask(0o077)
  build(process.argv.length === 3 ? process.argv[2] : undefined)
  console.log('已建立備份執行目錄，尚未加入私人設定或啟用排程。')
} catch (error) {
  console.error(error.code ? '無法建立備份目錄，請確認安裝、路徑及權限：' + error.code : error.message)
  process.exitCode = 1
}
