package io.github.larkx.sth

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

fun mobileFeatures(activity: MainActivity, links: WorkspaceLinks): MobileFeatures = MobileExtras(activity, links)

class MobileExtras(private val activity: MainActivity, private val links: WorkspaceLinks) : MobileFeatures {
    override fun captureIntent(): Intent = Intent(activity, CaptureActivity::class.java).setAction("io.github.larkx.sth.CAPTURE")
    private val queue by lazy { NoteQueue(activity.noBackupFilesDir, BuildConfig.ORIGIN) }
    private val channel = "sth-tasks"
    private val prefs by lazy { activity.getSharedPreferences("mobile", 0) }
    private val manager by lazy { activity.getSystemService(NotificationManager::class.java) }
    private val permission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        prefs.edit().putBoolean("notify", it).apply()
        activity.wake()
    }
    private fun notifyEnabled() = prefs.getBoolean("notify", false) && manager.areNotificationsEnabled()
    private fun toggle() {
        if (notifyEnabled()) prefs.edit().putBoolean("notify", false).apply()
        else {
            manager.createNotificationChannel(NotificationChannel(channel, "任务进度", NotificationManager.IMPORTANCE_DEFAULT))
            if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
            prefs.edit().putBoolean("notify", true).apply()
        }
        activity.wake()
    }

    private fun notifyTask() {
        if (!notifyEnabled()) return
        if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val target = Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.ORIGIN + "/jobs"), activity, MainActivity::class.java)
        val open = PendingIntent.getActivity(activity, 1, target, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        manager.notify(1, Notification.Builder(activity, channel)
            .setContentTitle("Sth 任务状态已更新").setContentText("打开工作区查看任务进度。")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setSmallIcon(R.drawable.ic_sth)
            .setAutoCancel(true).setContentIntent(open).build())
    }

    private var offered: String? = null
    private var epoch = 0
    override fun reset() { epoch++; offered = null }

    override fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "SthMobile", setOf(BuildConfig.ORIGIN)) { _, message, origin, main, proxy ->
            if (!main || !links.sameOrigin(origin.toString()) || !links.isPage(view.url) || !activity.unlocked) return@addWebMessageListener
            val raw = message.data?.takeIf { it.length <= 256 } ?: return@addWebMessageListener
            val data = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
            val page = epoch
            when (data.optString("type")) {
                "toggle" -> toggle()
                "notify" -> notifyTask()
                "next", "ack" -> {
                    val ack = if (data.optString("type") == "ack") data.optString("stepId") else null
                    if (ack != null && ack != offered) return@addWebMessageListener
                    activity.lifecycleScope.launch {
                        val response = withContext(Dispatchers.IO) {
                            runCatching {
                                if (ack != null) check(queue.confirm(ack))
                                val next = queue.peek()
                                JSONObject().apply {
                                    if (next != null) put("stepId", next.stepId).put("body", next.body)
                                    put("notifications", notifyEnabled())
                                }
                            }.getOrNull()
                        }
                        if (page != epoch || !activity.unlocked || !links.isPage(view.url)) return@launch
                        if (response == null) {
                            Toast.makeText(activity, "请检查本机待提交记录。", Toast.LENGTH_SHORT).show()
                            return@launch
                        }
                        offered = response.optString("stepId").ifEmpty { null }
                        if (ack != null && offered == null) Toast.makeText(activity, "速记已提交", Toast.LENGTH_SHORT).show()
                        runCatching { proxy.postMessage(response.toString()) }
                    }
                }
            }
        }
    }
}
