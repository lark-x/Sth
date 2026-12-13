import test from 'node:test'
import assert from 'node:assert/strict'
import { checkLinks, verifyWorkspace } from './check-links.mjs'

const origin = 'https://test.invalid'
const entry = (fingerprint = 'AF', name = 'io.github.larkx.sth') => ({
  relation: ['delegate_permission/common.handle_all_urls'],
  target: { namespace: 'android_app', package_name: name, sha256_cert_fingerprints: [Array(32).fill(fingerprint).join(':')] },
})
test('only the configured site, package and signing identity are accepted', async () => {
  const file = [entry()]
  assert.equal(await checkLinks(origin, file, async (url, options) => {
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.equal(url.pathname, '/.well-known/assetlinks.json')
    return Response.json([entry('EE'), entry('af')])
  }), origin + '/.well-known/assetlinks.json')
  for (const bad of ['http://test.invalid', origin + '/app', origin + ':8443', 'https://user@test.invalid']) {
    await assert.rejects(checkLinks(bad, file, async () => Response.json(file)), /HTTPS/)
  }
  for (const reply of [Response.json([entry('EE')]), Response.json([entry('AF', 'io.github.larkx.sth.debug')]),
      Response.json([], { status: 302 }), new Response(JSON.stringify(file)), Response.json([{ ...entry(), relation: [] }])]) {
    await assert.rejects(checkLinks(origin, file, async () => reply))
  }
})

test('compiled app links must match the intended workspace even when two APKs use the same signer', () => {
  const manifest = `
    E: intent-filter (line=12)
      A: android:autoVerify(0x010104ee)=(type 0x12)0xffffffff
      E: data
        A: android:scheme(0x01010027)="https" (Raw: "https")
        A: android:host(0x01010028)="test.invalid" (Raw: "test.invalid")`
  assert.equal(verifyWorkspace(manifest, origin + '/'), origin)
  assert.throws(() => verifyWorkspace(manifest, 'https://other.invalid'), /域名与配置不符/)
  for (const bad of [manifest + manifest, manifest.replace('https', 'http'), manifest.replace('0xffffffff', '0x0'),
    manifest + '\n A: android:port(0x01010029)="8443"']) {
    assert.throws(() => verifyWorkspace(bad, origin), /自动验证/)
  }
})
