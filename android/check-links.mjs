// Compare the published relationship with the certificate extracted from the personal APK.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const relation = 'delegate_permission/common.handle_all_urls'
const app = 'io.github.larkx.sth'
const cert = /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/i

function matches(statement, fingerprint) {
  const target = statement?.target
  return target?.namespace === 'android_app' && target.package_name === app &&
    Array.isArray(statement.relation) && statement.relation.includes(relation) &&
    Array.isArray(target.sha256_cert_fingerprints) &&
    target.sha256_cert_fingerprints.some(value => typeof value === 'string' && value.toUpperCase() === fingerprint)
}

// assetlinks.json only identifies the app and certificate. Read the host separately
// from the compiled manifest so a signed APK for another workspace cannot pass.
export function apkOrigin(manifest) {
  const filters = manifest.split(/^[ \t]*E: intent-filter\b/m).slice(1)
  const verified = filters.filter(part => /android:autoVerify\([^)]*\)=\(type 0x12\)0xffffffff/i.test(part))
  const hosts = [...manifest.matchAll(/android:host\([^)]*\)="([^"]+)"/g)].map(m => m[1])
  const schemes = [...manifest.matchAll(/android:scheme\([^)]*\)="([^"]+)"/g)].map(m => m[1])
  if (verified.length !== 1 || hosts.length !== 1 || schemes.length !== 1 || schemes[0] !== 'https' ||
      !verified[0].includes('android:host(') || !verified[0].includes('android:scheme(') ||
      manifest.includes('android:port(') || !/^[a-z0-9.-]+$/.test(hosts[0])) {
    throw new Error('APK 必须包含单一 HTTPS 域名并启用自动验证')
  }
  return 'https://' + hosts[0]
}

export function verifyWorkspace(manifest, origin) {
  const actual = apkOrigin(manifest)
  if (origin !== actual && origin !== actual + '/') throw new Error('APK 域名与配置不符，请检查 STH_ANDROID_ORIGIN')
  return actual
}

export async function checkLinks(origin, expected, request = fetch) {
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !url.hostname.includes('.') ||
      ![url.origin, url.origin + '/'].includes(origin)) throw new Error('需要规范的 HTTPS 工作区根地址')
  const fingerprint = expected?.[0]?.target?.sha256_cert_fingerprints?.[0]?.toUpperCase()
  if (!cert.test(fingerprint) || !matches(expected[0], fingerprint)) throw new Error('请先用正式 APK 生成关联文件')
  const target = new URL('/.well-known/assetlinks.json', url)
  const response = await request(target, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000) })
  if (response.status !== 200 || response.redirected ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Error('关联文件必须无需登录，直接返回 HTTP 200 和 application/json')
  }
  const published = await response.json()
  if (!Array.isArray(published) || !published.some(item => matches(item, fingerprint))) {
    throw new Error('网站未授权此包名和签名证书处理链接')
  }
  return target.href
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const origin = process.env.STH_ANDROID_ORIGIN
  if (!origin || !process.argv[2]) throw new Error('请设置 STH_ANDROID_ORIGIN 并传入正式 assetlinks.json 路径')
  console.log('网站关联匹配', await checkLinks(origin, JSON.parse(readFileSync(process.argv[2], 'utf8'))))
}
