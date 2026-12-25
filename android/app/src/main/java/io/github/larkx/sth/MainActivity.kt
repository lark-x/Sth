package io.github.larkx.sth

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.doOnLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

interface MobileFeatures {
    fun captureIntent(): Intent
    fun attach(view: WebView)
    fun reset()
}

class MainActivity : ProtectedActivity() {
    private val links = WorkspaceLinks(BuildConfig.ORIGIN)
    private val extras: MobileFeatures? = mobileFeatures(this, links)
    private val files = WorkspaceFiles(this, links)
    private lateinit var web: WebView
    private var loading by mutableStateOf(true)
    private var failure by mutableStateOf<String?>(null)
    private var surfaceColor by mutableStateOf(Color.White)
    private var canBridge = false
    private var destination = BuildConfig.ORIGIN + "/"
    private var pending: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        installShortcut()
        destination = savedInstanceState?.getString("page")?.takeIf(links::isPage)
            ?: launchUrl(intent) ?: destination
        web = WebView(this).apply {
            // A wrap-content WebView uses the document to size itself and can resolve vh/dvh as 0.
            layoutParams = ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT)
        }
        configure()
        setContent {
            MaterialTheme {
                Surface(Modifier.fillMaxSize(), color = surfaceColor) {
                    Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                        val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
                        LaunchedEffect(keyboard, loading) {
                            if (!loading && links.isPage(web.url)) {
                                web.evaluateJavascript("window.sthWorkspace?.keyboard($keyboard)", null)
                            }
                        }
                        BackHandler { back() }
                        AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
                        if (loading) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        failure?.let { text ->
                            Surface(Modifier.fillMaxSize()) {
                                Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.Center,
                                    horizontalAlignment = Alignment.CenterHorizontally) {
                                    Text("Sth", style = MaterialTheme.typography.headlineMedium)
                                    Spacer(Modifier.height(16.dp))
                                    Text(text)
                                    Spacer(Modifier.height(16.dp))
                                    if (extras != null) TextButton(onClick = { startActivity(extras.captureIntent()) }) {
                                        Text("离线速记")
                                    }
                                    if (canBridge) Button(onClick = { load(destination) }) { Text("重新连接") }
                                }
                            }
                        }
                    }
                }
            }
        }
        // WebView can cache zero viewport units if navigation precedes Compose measurement.
        if (canBridge) web.doOnLayout { load(pending ?: destination) }
        else showFailure("请更新系统 WebView 后重新打开 Sth。")
    }

    private fun installShortcut() {
        val manager = getSystemService(ShortcutManager::class.java)
        runCatching {
            if (extras != null) {
                val capture = extras.captureIntent()
                val shortcut = ShortcutInfo.Builder(this, "capture-note")
                    .setShortLabel("速记").setIcon(Icon.createWithResource(this, R.drawable.ic_sth))
                    .setIntent(capture).build()
                manager.addDynamicShortcuts(listOf(shortcut))
            } else if (manager.dynamicShortcuts.any { it.id == "capture-note" }) {
                manager.removeDynamicShortcuts(listOf("capture-note"))
            }
        }
    }

    private fun launchUrl(intent: Intent): String? =
        intent.dataString?.takeIf { intent.action == Intent.ACTION_VIEW && links.isPage(it) }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val url = launchUrl(intent) ?: return
        if (!canBridge) return
        if (failure != null) load(url)
        else if (loading) pending = url
        else open(url)
    }

    private fun load(url: String) {
        if (!links.isPage(url)) return
        pending = null
        destination = url
        failure = null
        loading = true
        web.loadUrl(url)
    }

    private fun open(url: String) {
        if (!links.isPage(url)) return
        if (!links.isPage(web.url)) {
            message("请先返回工作区，再打开链接。")
            return
        }
        // The web router owns edit guards and restores the target after login.
        web.evaluateJavascript("window.sthWorkspace?.open(" + JSONObject.quote(url) + ")") {
            if (it != "true") message("无法打开链接，请检查工作区版本。")
        }
    }

    private fun back() {
        if (failure != null) {
            if (!canBridge || !web.canGoBack()) finish()
            else { failure = null; web.goBack() }
            return
        }
        web.evaluateJavascript("window.sthWorkspace?.back()") { result ->
            when {
                result == "\"handled\"" -> Unit
                web.canGoBack() -> web.goBack()
                result == "\"dirty\"" -> message("还有未保存的修改，请先保存或在工作区内确认离开。")
                else -> moveTaskToBack(true)
            }
        }
    }

    private fun message(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private fun showFailure(text: String) {
        loading = false
        failure = text
        pending?.let { destination = it; pending = null }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configure() {
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        canBridge = files.attach(web)
        if (canBridge) {
            attachNativeBridge(web)
            extras?.attach(web)
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                val raw = uri.toString()
                if (links.isPage(raw)) return false
                if (!request.isForMainFrame) return true
                if (links.sameOrigin(raw)) {
                    return !listOf("/api/web/exports/", "/api/web/assets/", "/api/web/media/").any {
                        uri.path?.startsWith(it) == true
                    }
                }
                if (request.hasGesture() && uri.scheme in listOf("https", "http") && uri.userInfo == null) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
                    catch (_: ActivityNotFoundException) { message("未找到浏览器。") }
                } else message("已阻止工作区以外的跳转。")
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                extras?.reset()
                files.clearPage()
                loading = true
                if (links.isPage(url)) destination = url
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (url != view.url) return
                loading = false
                if (failure == null) {
                    pending?.let { pending = null; open(it) }
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showFailure("无法连接工作区，请检查网络和 HTTPS 配置。")
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame) showFailure("工作区暂时不可用（HTTP ${response.statusCode}）。")
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) =
                links.isPage(view.url) && files.select(callback, params)
        }
    }

    private fun attachNativeBridge(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val hexColor = Regex("^#[0-9a-fA-F]{6}$")
        WebViewCompat.addWebMessageListener(view, "SthNative", setOf(BuildConfig.ORIGIN)) { _, message, origin, main, _ ->
            if (!main || !links.sameOrigin(origin.toString()) || !links.isPage(view.url)) return@addWebMessageListener
            val raw = message.data?.takeIf { it.length <= 256 } ?: return@addWebMessageListener
            val data = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
            when (data.optString("type")) {
                "theme" -> {
                    val isNight = data.optString("theme") == "night"
                    val colorHex = data.optString("color").takeIf { hexColor.matches(it) }
                    runOnUiThread {
                        if (colorHex != null) {
                            surfaceColor = Color(android.graphics.Color.parseColor(colorHex))
                        }
                        WindowCompat.getInsetsController(window, window.decorView).apply {
                            isAppearanceLightStatusBars = !isNight
                            isAppearanceLightNavigationBars = !isNight
                        }
                    }
                }
                "haptic" -> {
                    val code = when (data.optString("style")) {
                        "medium" -> HapticFeedbackConstants.KEYBOARD_TAP
                        "success" -> if (Build.VERSION.SDK_INT >= 30) {
                            HapticFeedbackConstants.CONFIRM
                        } else {
                            HapticFeedbackConstants.CONTEXT_CLICK
                        }
                        else -> HapticFeedbackConstants.CLOCK_TICK
                    }
                    runOnUiThread { view.performHapticFeedback(code) }
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        val current = if (failure != null || loading) destination else web.url?.takeIf(links::isPage)
        outState.putString("page", pending ?: current ?: destination)
        super.onSaveInstanceState(outState)
    }

    override fun onPause() {
        web.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        wake()
    }

    override fun onUnlocked() = wake()

    fun wake() {
        if (extras != null && unlocked && links.isPage(web.url)) {
            web.evaluateJavascript("window.dispatchEvent(new Event('sth:resume'))", null)
        }
    }

    override fun onDestroy() {
        files.clearPage()
        web.stopLoading()
        (web.parent as? android.view.ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }
}
