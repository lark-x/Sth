// Make deployment files from the APK's actual signer. No signing credentials are needed.
import { apkOrigin, checkLinks, verifyWorkspace } from './check-links.mjs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const file = process.argv[2]
const debug = process.argv.includes('--debug')
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
if (!file || !sdk) throw new Error('需要 APK 路径及 ANDROID_HOME')
const apk = resolve(file)
const tools = join(sdk, 'build-tools', '35.0.0')
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' })
const aapt = join(tools, process.platform === 'win32' ? 'aapt.exe' : 'aapt')
const metadata = run(aapt, ['dump', 'badging', apk])
const manifest = run(aapt, ['dump', 'xmltree', apk, 'AndroidManifest.xml'])
const origin = process.env.STH_ANDROID_ORIGIN
const workspace = debug && !origin ? apkOrigin(manifest) : verifyWorkspace(manifest, origin)
const checkSite = process.argv.includes('--check-links')
if (checkSite && debug) throw new Error('不能使用调试签名验证正式站点')
const packageName = /^package: name='([^']+)'/m.exec(metadata)?.[1]
if (packageName !== 'io.github.larkx.sth' + (debug ? '.debug' : '') ||
    debug !== /^application-debuggable/m.test(metadata)) throw new Error('包名或构建类型不匹配')
const signing = run('java', ['-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--print-certs', apk])
const fingerprint = /^Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})$/im.exec(signing)?.[1]
if (!fingerprint) throw new Error('无法验证签名证书')
const association = [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app', package_name: packageName,
    sha256_cert_fingerprints: [fingerprint.toUpperCase().match(/../g).join(':')],
  },
}]
const sha = createHash('sha256').update(readFileSync(apk)).digest('hex')
const target = join(dirname(apk), debug ? 'assetlinks.debug.json' : 'assetlinks.json')
writeFileSync(target, JSON.stringify(association, null, 2) + '\n')
writeFileSync(apk + '.sha256', sha + '  ' + basename(apk) + '\n')
console.log(packageName, workspace, sha, target)
if (checkSite) console.log('网站关联匹配', await checkLinks(workspace, association))
