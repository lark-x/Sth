package io.github.larkx.sth

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class WorkspaceFiles(private val activity: ComponentActivity, private val links: WorkspaceLinks) {
    private var upload: ValueCallback<Array<Uri>>? = null
    private var buffer: ExportBuffer? = null
    private var saving = false
    private var completion: ((String) -> Unit)? = null

    private val choose = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val selection = uri?.takeIf { it.scheme == "content" }?.let { arrayOf(it) }
        upload?.onReceiveValue(selection)
        upload = null
    }

    fun select(callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
        if (upload != null || params.mode != FileChooserParams.MODE_OPEN) return false
        val types = params.acceptTypes.toList().flatMap { it.split(',') }.map { it.trim() }
            .filter { it.startsWith("image/") || it.startsWith("audio/") }
            .ifEmpty { listOf("image/*", "audio/*") }
        upload = callback
        try {
            choose.launch(types.toTypedArray())
        } catch (_: android.content.ActivityNotFoundException) {
            upload = null
            return false
        }
        return true
    }

    private fun finish(status: String) {
        val reply = completion
        completion = null
        buffer = null
        saving = false
        reply?.invoke(status)
    }

    private val create = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val file = buffer ?: return@registerForActivityResult
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            finish("cancel")
        } else {
            activity.lifecycleScope.launch {
                val success = withContext(Dispatchers.IO) {
                    runCatching {
                        require(uri.scheme == "content")
                        requireNotNull(activity.contentResolver.openOutputStream(uri, "wt")).use(file::save)
                    }.isSuccess
                }
                finish(if (success) "ok" else "error")
            }
        }
    }

    // Only the configured top-level workspace can request a user-selected save destination.
    fun attach(view: WebView): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        WebViewCompat.addWebMessageListener(view, "SthFiles", setOf(BuildConfig.ORIGIN)) { _, message, origin, main, proxy ->
            if (!main || !links.sameOrigin(origin.toString())) return@addWebMessageListener
            val raw = message.data ?: return@addWebMessageListener
            if (raw.length > 34000) return@addWebMessageListener
            val json = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
            val id = json.optString("id")
            val seq = json.optInt("seq", -1)
            fun respond(status: String) {
                val reply = JSONObject().put("id", id).put("seq", seq).put("status", status)
                runCatching { proxy.postMessage(reply.toString()) }
            }
            if (saving) {
                respond("error")
                return@addWebMessageListener
            }
            try {
                when (json.getString("type")) {
                    "start" -> {
                        require(seq == 0)
                        buffer = ExportBuffer(id, json.getString("filename"), json.getInt("size"), json.getString("digest"))
                        respond("ok")
                    }
                    "chunk" -> {
                        val file = requireNotNull(buffer)
                        require(file.id == id)
                        file.append(seq, json.getString("data"))
                        respond("ok")
                    }
                    "save" -> {
                        val file = requireNotNull(buffer)
                        require(file.id == id)
                        completion = ::respond
                        saving = true
                        activity.lifecycleScope.launch {
                            try {
                                withContext(Dispatchers.Default) { file.verify(seq) }
                                create.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                    addCategory(Intent.CATEGORY_OPENABLE)
                                    type = file.mime
                                    putExtra(Intent.EXTRA_TITLE, file.name)
                                })
                            } catch (_: Exception) {
                                finish("error")
                            }
                        }
                    }
                    else -> respond("error")
                }
            } catch (_: Exception) {
                buffer = null
                respond("error")
            }
        }
        return true
    }

    fun clearPage() {
        upload?.onReceiveValue(null)
        upload = null
        if (!saving) buffer = null
    }
}
