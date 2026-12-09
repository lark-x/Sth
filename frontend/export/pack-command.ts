import { computed, onBeforeUnmount, ref, watch } from 'vue'

/** Shared shell-safe Story Pack command and clipboard lifecycle. */
export function usePackCommand(projectId: () => string, visible: () => boolean = () => true) {
  const commandMode = ref<'docker' | 'local'>('docker'), copied = ref('')
  let sequence = 0
  watch(() => [projectId(), visible(), commandMode.value], () => { copied.value = ''; sequence++ }, { flush: 'sync' })
  onBeforeUnmount(() => { sequence++ })
  const command = computed(() => {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(projectId())) return ''
    const args = `--project "${projectId()}" --out ${commandMode.value === 'docker' ? '/tmp/story-pack' : '"./story-pack"'} --strict --deterministic`
    return commandMode.value === 'docker'
      ? `docker compose exec -T web node scripts/export-pack.ts ${args}\ndocker compose cp web:/tmp/story-pack ./story-pack`
      : `npm run export:pack -- ${args}`
  })
  async function copyCommand() {
    const text = command.value, current = ++sequence
    if (!text) return
    try { await navigator.clipboard.writeText(text); if (current === sequence) copied.value = '已复制' }
    catch { if (current === sequence) copied.value = '剪贴板不可用，请选择上方命令手动复制。' }
  }
  return { commandMode, copied, command, copyCommand }
}
