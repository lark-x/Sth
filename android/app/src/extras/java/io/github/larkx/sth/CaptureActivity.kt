package io.github.larkx.sth

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import androidx.lifecycle.withResumed
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class CaptureActivity : ProtectedActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val shared = when (intent.action) {
            Intent.ACTION_SEND -> if (intent.type == "text/plain") runCatching {
                intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
            }.getOrNull() else null
            "io.github.larkx.sth.CAPTURE" -> ""
            else -> null
        }
        if (!BuildConfig.EXTRAS || shared == null) { finish(); return }
        enableEdgeToEdge()
        val queue = NoteQueue(noBackupFilesDir, BuildConfig.ORIGIN)
        setContent {
            var body by rememberSaveable { mutableStateOf(shared.takeIf { it.length <= NoteQueue.MAX_LENGTH }.orEmpty()) }
            var status by remember { mutableStateOf("") }
            var confirmed by rememberSaveable { mutableStateOf<String?>(null) }
            var discard by rememberSaveable { mutableStateOf(false) }
            val busy = confirmed != null
            fun leave() {
                if (busy) return
                if (body.isNotBlank() && body != shared) discard = true else finish()
            }
            BackHandler { leave() }
            LaunchedEffect(confirmed) {
                val step = confirmed ?: return@LaunchedEffect
                val text = body
                val saved = withContext(Dispatchers.IO) {
                    runCatching { queue.add(UUID.fromString(step), text) }.isSuccess
                }
                if (saved) {
                    lifecycle.withResumed {
                        startActivity(Intent(this@CaptureActivity, MainActivity::class.java))
                        finish()
                    }
                } else {
                    status = "未保存，请检查本机空间或先提交积压记录。"
                    confirmed = null
                }
            }
            LaunchedEffect(Unit) {
                status = if (shared.length > NoteQueue.MAX_LENGTH) "分享内容过长，请分段分享。"
                else withContext(Dispatchers.IO) {
                    runCatching { "本机待提交 ${queue.count()} 条" }.getOrDefault("本机待提交列表不可用")
                }
            }
            MaterialTheme {
                if (discard) AlertDialog(
                    onDismissRequest = { discard = false },
                    title = { Text("放弃这条速记？") },
                    text = { Text("编辑的内容尚未保存。") },
                    confirmButton = { TextButton(onClick = { finish() }) { Text("放弃") } },
                    dismissButton = { TextButton(onClick = { discard = false }) { Text("继续编辑") } },
                )
                Surface(Modifier.fillMaxSize()) {
                    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
                        val compact = maxHeight < 320.dp
                        Column(Modifier.fillMaxSize().padding(if (compact) 6.dp else 20.dp),
                            verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 12.dp)) {
                            if (!compact) {
                                Text("速记", style = MaterialTheme.typography.headlineMedium)
                                Text("确认后保存在本机，联网并登录 ${BuildConfig.ORIGIN} 时补交。")
                            }
                            OutlinedTextField(body, { if (confirmed == null) body = it },
                                modifier = Modifier.fillMaxWidth().weight(1f),
                                enabled = !busy, placeholder = { Text("写下一句话…") })
                            if (!compact) Text(status)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                                TextButton(onClick = { leave() }, enabled = !busy) { Text("取消") }
                                if (compact) Text(status, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, maxLines = 2)
                                Button(enabled = !busy && NoteQueue.valid(body), onClick = {
                                    if (unlocked && confirmed == null) confirmed = UUID.randomUUID().toString()
                                }) { Text("保存并打开 Sth") }
                            }
                        }
                    }
                }
            }
        }
    }
}
