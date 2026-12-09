package app.lumen.browser

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.SearchManager
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.Charset
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Lumen Browser für Android.
 * - Jeder Tab ist eine eigene WebView (Chromium von Android).
 * - Die Oberfläche (Adresszeile, Startseite, News, Lesezeichen, Einstellungen, Tab-Übersicht)
 *   ist HTML im Lumen-Design und liegt in einer eigenen WebView über den Tabs. Sie spricht
 *   über "LumenAndroid" (Bridge) mit dieser Klasse. Webseiten bekommen die Bridge nie.
 * - Oberfläche, Lumen Player und PDF-Viewer werden aus den App-Dateien unter eigenen
 *   https-Adressen ausgeliefert (ui.lumen.local / player.lumen.local), damit YouTube-
 *   Einbettungen wie im Desktop-Browser funktionieren.
 */
class MainActivity : ComponentActivity() {

    companion object {
        private const val UI_HOST = "ui.lumen.local"
        private const val PLAYER_HOST = "player.lumen.local"
        private const val UI_URL = "https://ui.lumen.local/index.html"
        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private val DOC_ID = Regex("[a-f0-9-]{36}")
    }

    private lateinit var root: FrameLayout
    private lateinit var content: FrameLayout
    private lateinit var ui: WebView

    private val tabs = HashMap<Int, WebView>()
    private val desktopTabs = HashSet<Int>()
    private var activeTab = -1
    private var nativeTabSeq = 1_000_000
    private var uiReady = false
    private val pendingJs = ArrayList<String>()
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newCachedThreadPool()
    private val prefs by lazy { getSharedPreferences("lumen", Context.MODE_PRIVATE) }
    private val pdfDir by lazy { File(cacheDir, "pdf").apply { mkdirs() } }
    private val pdfLock = Any()
    private val renderers = HashMap<String, Pair<ParcelFileDescriptor, PdfRenderer>>()

    private var customView: View? = null
    private var customCallback: WebChromeClient.CustomViewCallback? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var mobileUA = ""
    private var chromeVersion = "131.0.0.0"
    @Volatile private var autoLumen = false
    @Volatile private var lang = "de"

    private fun t(de: String, en: String) = if (lang == "en") en else de

    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = fileCallback
        fileCallback = null
        cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
    }
    private val openDoc = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) openUri(uri, contentResolver.getType(uri))
    }
    private val roleRequest = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        emit("default", defaultStatusJson())
    }

    /* ------------------------------------------------------------------ Start */

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val bg = Color.parseColor("#09090b")
        setBars("#09090b", false)

        root = FrameLayout(this)
        root.setBackgroundColor(bg)
        content = FrameLayout(this)
        content.setBackgroundColor(Color.WHITE)
        root.addView(content, FrameLayout.LayoutParams(MATCH, MATCH))
        ui = WebView(this)
        ui.setBackgroundColor(Color.TRANSPARENT)
        root.addView(ui, FrameLayout.LayoutParams(MATCH, MATCH))
        setContentView(root)

        mobileUA = WebSettings.getDefaultUserAgent(this)
            .replace("; wv)", ")")
            .replace(Regex(" Version/[\\d.]+"), "")
        Regex("Chrome/([\\d.]+)").find(mobileUA)?.let { chromeVersion = it.groupValues[1] }

        ui.settings.javaScriptEnabled = true
        ui.settings.domStorageEnabled = true
        ui.settings.textZoom = 100
        ui.settings.allowFileAccess = false
        ui.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = intercept(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == UI_HOST) return false
                emit("open-url", JSONObject().put("url", request.url.toString()).put("newTab", true))
                return true
            }
        }
        ui.webChromeClient = WebChromeClient()
        ui.addJavascriptInterface(Bridge(), "LumenAndroid")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) { hideCustom(); return }
                ui.evaluateJavascript("(window.__lumenBack&&window.__lumenBack())?'1':'0'") { r ->
                    if (r?.contains("1") == true) return@evaluateJavascript
                    val w = tabs[activeTab]
                    if (w != null && w.canGoBack()) w.goBack() else moveTaskToBack(true)
                }
            }
        })

        ui.loadUrl(UI_URL)
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        tabs.values.forEach { it.destroy() }
        tabs.clear()
        ui.destroy()
        synchronized(pdfLock) {
            renderers.values.forEach { (pfd, r) -> try { r.close(); pfd.close() } catch (_: Exception) { } }
            renderers.clear()
        }
        super.onDestroy()
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        when (i.action) {
            Intent.ACTION_VIEW -> {
                val u = i.data ?: return
                val s = u.scheme ?: ""
                if (s == "http" || s == "https") emit("open-url", JSONObject().put("url", u.toString()).put("newTab", true))
                else openUri(u, i.type ?: contentResolver.getType(u))
            }
            Intent.ACTION_SEND -> {
                val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: return
                emit("open-url", JSONObject().put("url", text).put("newTab", true).put("search", true))
            }
            Intent.ACTION_WEB_SEARCH, Intent.ACTION_SEARCH -> {
                val q = i.getStringExtra(SearchManager.QUERY) ?: return
                emit("open-url", JSONObject().put("url", q).put("newTab", true).put("search", true))
            }
        }
    }

    /* ------------------------------------------------------------------ Oberfläche */

    private fun emit(name: String, data: Any) {
        val js = "window.__lumenEvt&&__lumenEvt(" + JSONObject.quote(name) + "," + JSONObject.quote(data.toString()) + ")"
        main.post { if (uiReady) ui.evaluateJavascript(js, null) else pendingJs.add(js) }
    }

    private fun reply(id: Int, json: String) {
        val js = "window.__lumenReply&&__lumenReply(" + id + "," + JSONObject.quote(json) + ")"
        main.post { ui.evaluateJavascript(js, null) }
    }

    private fun applyLayout(full: Boolean, barCss: Int) {
        val barPx = (barCss * resources.displayMetrics.density).toInt()
        val c = content.layoutParams as FrameLayout.LayoutParams
        if (c.topMargin != barPx) { c.topMargin = barPx; content.layoutParams = c }
        val u = ui.layoutParams as FrameLayout.LayoutParams
        val h = if (full) MATCH else barPx
        if (u.height != h) { u.height = h; ui.layoutParams = u }
    }

    @Suppress("DEPRECATION")
    private fun setBars(color: String, light: Boolean) {
        try {
            val c = Color.parseColor(color)
            window.statusBarColor = c
            window.navigationBarColor = c
            val ctl = WindowInsetsControllerCompat(window, window.decorView)
            ctl.isAppearanceLightStatusBars = light
            ctl.isAppearanceLightNavigationBars = light
        } catch (_: Exception) { }
    }

    private fun toast(msg: String) {
        main.post { Toast.makeText(this, msg, Toast.LENGTH_SHORT).show() }
    }

    /* ------------------------------------------------------------------ App-Dateien (Oberfläche, Player, PDF) */

    private fun mime(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "ico" -> "image/x-icon"
        else -> "application/octet-stream"
    }

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))

    private fun intercept(u: Uri): WebResourceResponse? {
        val host = u.host ?: return null
        if (u.scheme != "https" || (host != UI_HOST && host != PLAYER_HOST)) return null
        var path = u.path ?: "/"
        if (host == UI_HOST && path.startsWith("/pdf/")) return pdfResponse(u)
        if (path == "/" || path.isEmpty()) path = "/index.html"
        val asset = when {
            path.startsWith("/shared/") -> path.substring(1)
            host == UI_HOST -> "ui$path"
            else -> "player$path"
        }
        if (asset.contains("..")) return notFound()
        return try {
            WebResourceResponse(mime(asset), "utf-8", 200, "OK", mapOf("Cache-Control" to "no-cache"), assets.open(asset))
        } catch (_: Exception) {
            notFound()
        }
    }

    /* ------------------------------------------------------------------ PDF */

    private fun renderer(doc: String): PdfRenderer? {
        if (!DOC_ID.matches(doc)) return null
        renderers[doc]?.let { return it.second }
        val f = File(pdfDir, "$doc.pdf")
        if (!f.exists()) return null
        val pfd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
        val r = PdfRenderer(pfd)
        renderers[doc] = Pair(pfd, r)
        return r
    }

    private fun pdfResponse(u: Uri): WebResourceResponse {
        val doc = u.getQueryParameter("doc") ?: return notFound()
        synchronized(pdfLock) {
            val r = try { renderer(doc) } catch (_: Exception) { null } ?: return notFound()
            if (u.path == "/pdf/info") {
                val pages = JSONArray()
                for (i in 0 until r.pageCount) {
                    val p = r.openPage(i)
                    pages.put(JSONArray().put(p.width).put(p.height))
                    p.close()
                }
                val body = JSONObject().put("pages", pages).toString().toByteArray()
                return WebResourceResponse("application/json", "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(body))
            }
            val i = u.getQueryParameter("i")?.toIntOrNull() ?: 0
            if (i < 0 || i >= r.pageCount) return notFound()
            val want = (u.getQueryParameter("w")?.toIntOrNull() ?: 1200).coerceIn(200, 2000)
            val p = r.openPage(i)
            val h = (want.toLong() * p.height / p.width.coerceAtLeast(1)).toInt().coerceAtLeast(1)
            val bmp = Bitmap.createBitmap(want, h, Bitmap.Config.ARGB_8888)
            bmp.eraseColor(Color.WHITE)
            p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            p.close()
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 88, out)
            bmp.recycle()
            return WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "max-age=3600"), ByteArrayInputStream(out.toByteArray()))
        }
    }

    private fun showPdf(doc: String, name: String) {
        emit("open-url", JSONObject().put("url", "https://$UI_HOST/pdf.html?doc=$doc&name=" + Uri.encode(name)).put("newTab", true))
    }

    private fun openPdfFromUrl(url: String, name: String, ua: String?) {
        toast(t("PDF wird geladen …", "Loading PDF …"))
        io.execute {
            try {
                val doc = UUID.randomUUID().toString()
                val f = File(pdfDir, "$doc.pdf")
                if (url.startsWith("data:")) {
                    f.writeBytes(Base64.decode(url.substringAfter(','), Base64.DEFAULT))
                } else {
                    val c = connect(url, ua)
                    c.inputStream.use { inp -> f.outputStream().use { inp.copyTo(it) } }
                    c.disconnect()
                }
                showPdf(doc, name)
            } catch (e: Exception) {
                toast(t("PDF konnte nicht geladen werden", "Couldn't load the PDF") + ": " + e.message)
            }
        }
    }

    private fun displayName(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0)?.let { return it }
            }
        } catch (_: Exception) { }
        return uri.lastPathSegment ?: "Dokument.pdf"
    }

    private fun openUri(uri: Uri, mimeType: String?) {
        val mt = mimeType ?: ""
        val name = displayName(uri)
        if (mt == "application/pdf" || name.lowercase().endsWith(".pdf")) {
            io.execute {
                try {
                    val doc = UUID.randomUUID().toString()
                    val f = File(pdfDir, "$doc.pdf")
                    contentResolver.openInputStream(uri)?.use { inp -> f.outputStream().use { inp.copyTo(it) } }
                        ?: throw Exception("leer")
                    showPdf(doc, name)
                } catch (e: Exception) {
                    toast(t("PDF konnte nicht geöffnet werden", "Couldn't open the PDF"))
                }
            }
            return
        }
        if (uri.scheme == "content" && (mt.startsWith("image/") || mt.startsWith("video/") || mt.startsWith("audio/") || mt.startsWith("text/") || mt == "application/xhtml+xml")) {
            emit("open-url", JSONObject().put("url", uri.toString()).put("newTab", true))
            return
        }
        try {
            startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mimeType).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), name))
        } catch (_: Exception) {
            toast(t("Keine App zum Öffnen gefunden", "No app found to open this"))
        }
    }

    /* ------------------------------------------------------------------ Tabs */

    @SuppressLint("SetJavaScriptEnabled")
    private fun createTab(id: Int): WebView {
        tabs[id]?.let { return it }
        val w = WebView(this)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.setSupportMultipleWindows(true)
        s.javaScriptCanOpenWindowsAutomatically = false
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.mediaPlaybackRequiresUserGesture = false
        s.allowFileAccess = false
        s.allowContentAccess = true
        s.setGeolocationEnabled(false)
        s.userAgentString = mobileUA
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, emptySet())
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)
        w.webViewClient = TabClient(id)
        w.webChromeClient = TabChrome(id)
        w.setDownloadListener { url, ua, disposition, mimetype, _ -> onDownload(url, ua, disposition, mimetype) }
        w.setOnLongClickListener { longPress(id, w) }
        w.setFindListener { active, total, done -> if (done) emit("find", JSONObject().put("id", id).put("active", active + 1).put("total", total)) }
        w.visibility = if (id == activeTab) View.VISIBLE else View.GONE
        content.addView(w, FrameLayout.LayoutParams(MATCH, MATCH))
        tabs[id] = w
        return w
    }

    private fun showTab(id: Int) {
        activeTab = id
        tabs.forEach { (k, w) -> w.visibility = if (k == id) View.VISIBLE else View.GONE }
        tabs[id]?.requestFocus()
    }

    private fun closeTab(id: Int) {
        val w = tabs.remove(id) ?: return
        desktopTabs.remove(id)
        content.removeView(w)
        w.stopLoading()
        w.destroy()
    }

    private fun tabCommand(id: Int, cmd: String) {
        val w = tabs[id] ?: return
        when (cmd) {
            "back" -> if (w.canGoBack()) w.goBack()
            "forward" -> if (w.canGoForward()) w.goForward()
            "reload" -> w.reload()
            "stop" -> w.stopLoading()
            "desktop", "mobile" -> {
                val desktop = cmd == "desktop"
                if (desktop) desktopTabs.add(id) else desktopTabs.remove(id)
                w.settings.userAgentString = if (desktop)
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$chromeVersion Safari/537.36"
                else mobileUA
                w.reload()
            }
            "find-clear" -> w.clearMatches()
        }
    }

    private fun update(id: Int, w: WebView, loading: Boolean?) {
        val o = JSONObject()
            .put("id", id)
            .put("url", w.url ?: "")
            .put("title", w.title ?: "")
            .put("canBack", w.canGoBack())
            .put("canFwd", w.canGoForward())
            .put("desktop", desktopTabs.contains(id))
        if (loading != null) o.put("loading", loading)
        emit("tab", o)
    }

    private fun isYouTubeVideo(u: Uri): Boolean {
        val h = (u.host ?: "").lowercase()
        val p = u.path ?: ""
        if (h == "youtu.be" && p.length > 1) return true
        return (h == "youtube.com" || h.endsWith(".youtube.com")) && (p.startsWith("/watch") || p.startsWith("/shorts/") || p.startsWith("/live/"))
    }

    inner class TabClient(private val id: Int) : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = intercept(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            val s = (u.scheme ?: "").lowercase()
            if (s == "http" || s == "https") {
                if (request.isForMainFrame && autoLumen && isYouTubeVideo(u)) {
                    val curHost = Uri.parse(view.url ?: "").host ?: ""
                    if (!curHost.contains("youtube") && curHost != PLAYER_HOST) {
                        emit("lumen", JSONObject().put("url", u.toString()))
                        return true
                    }
                }
                return false
            }
            if (s == "about" || s == "data" || s == "blob" || s == "content" || s == "javascript") return false
            openExternal(u.toString())
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) { update(id, view, true) }
        override fun onPageFinished(view: WebView, url: String?) { update(id, view, false) }
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) { update(id, view, null) }
    }

    inner class TabChrome(private val id: Int) : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            emit("tab", JSONObject().put("id", id).put("progress", newProgress))
        }

        override fun onReceivedTitle(view: WebView, title: String?) { update(id, view, null) }

        override fun onReceivedIcon(view: WebView, icon: Bitmap?) {
            if (icon == null) return
            try {
                val small = Bitmap.createScaledBitmap(icon, 32, 32, true)
                val out = ByteArrayOutputStream()
                small.compress(Bitmap.CompressFormat.PNG, 100, out)
                emit("tab", JSONObject().put("id", id).put("favicon", "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)))
            } catch (_: Exception) { }
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) { showCustom(view, callback) }
        override fun onHideCustomView() { hideCustom() }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture) return false // Popup-Blocker
            val nid = nativeTabSeq++
            val w = createTab(nid)
            val transport = resultMsg.obj as WebView.WebViewTransport
            transport.webView = w
            resultMsg.sendToTarget()
            emit("tab-created", JSONObject().put("id", nid).put("active", true))
            return true
        }

        override fun onCloseWindow(window: WebView) { emit("tab-close", JSONObject().put("id", id)) }

        override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = filePathCallback
            return try {
                fileChooser.launch(fileChooserParams.createIntent())
                true
            } catch (_: Exception) {
                fileCallback = null
                false
            }
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            val drm = request.resources.filter { it == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID }.toTypedArray()
            if (drm.isNotEmpty()) request.grant(drm) else request.deny()
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            callback.invoke(origin, false, false)
        }
    }

    private fun showCustom(v: View, cb: WebChromeClient.CustomViewCallback) {
        if (customView != null) { cb.onCustomViewHidden(); return }
        customView = v
        customCallback = cb
        v.setBackgroundColor(Color.BLACK)
        root.addView(v, FrameLayout.LayoutParams(MATCH, MATCH))
        val ctl = WindowInsetsControllerCompat(window, window.decorView)
        ctl.hide(WindowInsetsCompat.Type.systemBars())
        ctl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        emit("fullscreen", JSONObject().put("on", true))
    }

    private fun hideCustom() {
        val v = customView ?: return
        root.removeView(v)
        customView = null
        WindowInsetsControllerCompat(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        customCallback?.onCustomViewHidden()
        customCallback = null
        emit("fullscreen", JSONObject().put("on", false))
    }

    private fun longPress(id: Int, w: WebView): Boolean {
        val r = w.hitTestResult
        val o = JSONObject().put("id", id)
        when (r.type) {
            WebView.HitTestResult.SRC_ANCHOR_TYPE -> o.put("link", r.extra)
            WebView.HitTestResult.IMAGE_TYPE -> o.put("img", r.extra)
            WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE -> {
                o.put("img", r.extra)
                val msg = main.obtainMessage()
                w.requestFocusNodeHref(msg)
                msg.data.getString("url")?.let { o.put("link", it) }
            }
            else -> return false
        }
        emit("context", o)
        return true
    }

    private fun openExternal(url: String) {
        try {
            val intent = if (url.startsWith("intent:")) {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    component = null
                    selector = null
                }
            } else {
                Intent(Intent.ACTION_VIEW, Uri.parse(url))
            }
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            val fallback = Regex("S\\.browser_fallback_url=([^;]+)").find(url)?.groupValues?.get(1)
            if (fallback != null) emit("open-url", JSONObject().put("url", Uri.decode(fallback)).put("newTab", false))
            else toast(t("Keine App für diesen Link gefunden", "No app found for this link"))
        } catch (_: Exception) {
            toast(t("Link kann nicht geöffnet werden", "Can't open this link"))
        }
    }

    /* ------------------------------------------------------------------ Downloads */

    private fun onDownload(url: String, ua: String?, disposition: String?, mimetype: String?) {
        val name = URLUtil.guessFileName(url, disposition, mimetype)
        if (mimetype == "application/pdf" || name.lowercase().endsWith(".pdf")) {
            openPdfFromUrl(url, name, ua)
            return
        }
        if (!url.startsWith("http")) {
            toast(t("Dieser Download wird nicht unterstützt", "This download isn't supported"))
            return
        }
        try {
            val req = DownloadManager.Request(Uri.parse(url))
                .setTitle(name)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                .addRequestHeader("User-Agent", ua ?: mobileUA)
            if (!mimetype.isNullOrEmpty()) req.setMimeType(mimetype)
            CookieManager.getInstance().getCookie(url)?.let { req.addRequestHeader("Cookie", it) }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val dId = dm.enqueue(req)
            emit("download", JSONObject().put("id", dId.toString()).put("name", name).put("url", url).put("mime", mimetype ?: "").put("time", System.currentTimeMillis()))
        } catch (e: Exception) {
            toast(t("Download fehlgeschlagen", "Download failed") + ": " + e.message)
        }
    }

    private fun downloadInfo(idsJson: String): String {
        val out = JSONObject()
        try {
            val ids = JSONArray(idsJson)
            if (ids.length() == 0) return out.toString()
            val arr = LongArray(ids.length()) { ids.getString(it).toLong() }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.query(DownloadManager.Query().setFilterById(*arr))?.use { c ->
                val iId = c.getColumnIndex(DownloadManager.COLUMN_ID)
                val iSt = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
                val iSo = c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                val iTo = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
                while (c.moveToNext()) {
                    val st = when (c.getInt(iSt)) {
                        DownloadManager.STATUS_SUCCESSFUL -> "completed"
                        DownloadManager.STATUS_FAILED -> "failed"
                        DownloadManager.STATUS_PAUSED -> "paused"
                        else -> "progressing"
                    }
                    out.put(c.getLong(iId).toString(), JSONObject().put("state", st).put("received", c.getLong(iSo)).put("total", c.getLong(iTo)))
                }
            }
        } catch (_: Exception) { }
        return out.toString()
    }

    private fun openDownload(id: String) {
        try {
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val dId = id.toLong()
            val uri = dm.getUriForDownloadedFile(dId)
            if (uri == null) { toast(t("Datei nicht gefunden", "File not found")); return }
            openUri(uri, dm.getMimeTypeForDownloadedFile(dId))
        } catch (_: Exception) {
            toast(t("Datei nicht gefunden", "File not found"))
        }
    }

    /* ------------------------------------------------------------------ Netzwerk */

    private fun connect(url: String, ua: String? = null, accept: String? = null): HttpURLConnection {
        var u = url
        repeat(6) {
            val c = URL(u).openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 15000
            c.readTimeout = 20000
            c.setRequestProperty("User-Agent", ua ?: mobileUA)
            c.setRequestProperty("Accept-Language", if (lang == "en") "en,de;q=0.8" else "de-CH,de;q=0.9,en;q=0.8")
            if (accept != null) c.setRequestProperty("Accept", accept)
            CookieManager.getInstance().getCookie(u)?.let { c.setRequestProperty("Cookie", it) }
            val code = c.responseCode
            if (code in 300..399) {
                val loc = c.getHeaderField("Location")
                c.disconnect()
                if (loc == null) throw Exception("HTTP $code")
                u = URL(URL(u), loc).toString()
                return@repeat
            }
            if (code >= 400) {
                c.disconnect()
                throw Exception("HTTP $code")
            }
            return c
        }
        throw Exception(t("Zu viele Weiterleitungen", "Too many redirects"))
    }

    private fun readText(c: HttpURLConnection): String {
        val type = c.contentType ?: ""
        val bytes = c.inputStream.use { it.readBytes() }
        c.disconnect()
        var cs = Regex("charset=[\"']?([\\w-]+)", RegexOption.IGNORE_CASE).find(type)?.groupValues?.get(1)
        if (cs == null) {
            val head = String(bytes, 0, minOf(300, bytes.size), Charsets.ISO_8859_1)
            cs = Regex("encoding=[\"']([\\w-]+)[\"']", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
        }
        val charset = try { if (cs != null) Charset.forName(cs) else Charsets.UTF_8 } catch (_: Exception) { Charsets.UTF_8 }
        return String(bytes, charset)
    }

    private fun fetchJson(url: String): String = try {
        if (!url.startsWith("http://") && !url.startsWith("https://")) throw Exception("Nur http/https")
        val c = connect(url, null, "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8")
        JSONObject().put("ok", true).put("text", readText(c)).toString()
    } catch (e: Exception) {
        JSONObject().put("ok", false).put("error", e.message ?: "Fehler").toString()
    }

    private fun suggestJson(q: String, engine: String): String {
        val items = JSONArray()
        try {
            val e = Uri.encode(q.take(200))
            val hl = if (lang == "en") "en" else "de"
            val url = when (engine) {
                "google", "youtube", "custom" -> "https://suggestqueries.google.com/complete/search?client=firefox&hl=$hl&ie=utf-8&oe=utf-8" + (if (engine == "youtube") "&ds=yt" else "") + "&q=$e"
                "bing" -> "https://api.bing.com/osjson.aspx?query=$e"
                "wikipedia" -> "https://$hl.wikipedia.org/w/api.php?action=opensearch&format=json&limit=8&search=$e"
                else -> "https://duckduckgo.com/ac/?q=$e&type=list"
            }
            val c = connect(url)
            val arr = JSONArray(readText(c))
            val list = arr.optJSONArray(1)
            if (list != null) for (i in 0 until minOf(8, list.length())) items.put(list.optString(i))
        } catch (_: Exception) { }
        return JSONObject().put("items", items).toString()
    }

    /* ------------------------------------------------------------------ Standardbrowser */

    private fun defaultStatusJson(): JSONObject {
        val rm = getSystemService(RoleManager::class.java)
        val available = rm != null && rm.isRoleAvailable(RoleManager.ROLE_BROWSER)
        val held = available && rm!!.isRoleHeld(RoleManager.ROLE_BROWSER)
        return JSONObject().put("supported", true).put("available", available).put("browser", held)
    }

    private fun requestDefaultBrowser() {
        val rm = getSystemService(RoleManager::class.java)
        if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_BROWSER) && !rm.isRoleHeld(RoleManager.ROLE_BROWSER)) {
            try {
                roleRequest.launch(rm.createRequestRoleIntent(RoleManager.ROLE_BROWSER))
                return
            } catch (_: Exception) { }
        }
        try {
            startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_SETTINGS))
        }
    }

    private fun clearData(what: String) {
        when (what) {
            "cookies" -> {
                CookieManager.getInstance().removeAllCookies(null)
                WebStorage.getInstance().deleteAllData()
            }
            "cache" -> {
                if (tabs.isEmpty()) WebView(this).apply { clearCache(true); destroy() }
                tabs.values.forEach { it.clearCache(true) }
                pdfDir.listFiles()?.forEach { if (it.name.endsWith(".pdf")) it.delete() }
            }
        }
    }

    private fun versionName(): String = try {
        packageManager.getPackageInfo(packageName, 0).versionName ?: ""
    } catch (_: Exception) { "" }

    /* ------------------------------------------------------------------ Brücke zur Oberfläche */

    inner class Bridge {
        @JavascriptInterface fun ready() {
            main.post {
                uiReady = true
                pendingJs.forEach { ui.evaluateJavascript(it, null) }
                pendingJs.clear()
            }
        }
        @JavascriptInterface fun get(key: String): String = prefs.getString("k_$key", "") ?: ""
        @JavascriptInterface fun set(key: String, value: String) { prefs.edit().putString("k_$key", value).apply() }
        @JavascriptInterface fun setOption(name: String, value: String) {
            when (name) {
                "autoLumen" -> autoLumen = value == "true"
                "lang" -> lang = if (value == "en") "en" else "de"
            }
        }
        @JavascriptInterface fun layout(full: Boolean, barCss: Int) { main.post { applyLayout(full, barCss) } }
        @JavascriptInterface fun barColor(color: String, light: Boolean) { main.post { setBars(color, light) } }

        @JavascriptInterface fun tabCreate(id: Int, url: String) { main.post { createTab(id).loadUrl(url) } }
        @JavascriptInterface fun tabLoad(id: Int, url: String) { main.post { createTab(id).loadUrl(url) } }
        @JavascriptInterface fun tabShow(id: Int) { main.post { showTab(id) } }
        @JavascriptInterface fun tabClose(id: Int) { main.post { closeTab(id) } }
        @JavascriptInterface fun tabCmd(id: Int, cmd: String) { main.post { tabCommand(id, cmd) } }
        @JavascriptInterface fun tabEval(id: Int, js: String) { main.post { tabs[id]?.evaluateJavascript(js, null) } }
        @JavascriptInterface fun tabFind(id: Int, q: String, next: Int) {
            main.post {
                val w = tabs[id] ?: return@post
                if (next == 0) w.findAllAsync(q) else w.findNext(next > 0)
            }
        }

        @JavascriptInterface fun fetchText(id: Int, url: String) { io.execute { reply(id, fetchJson(url)) } }
        @JavascriptInterface fun suggest(id: Int, q: String, engine: String) { io.execute { reply(id, suggestJson(q, engine)) } }

        @JavascriptInterface fun share(url: String, title: String) {
            main.post {
                try {
                    val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url).putExtra(Intent.EXTRA_SUBJECT, title)
                    startActivity(Intent.createChooser(i, title))
                } catch (_: Exception) { }
            }
        }
        @JavascriptInterface fun copy(text: String) {
            main.post {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Lumen", text))
            }
        }
        @JavascriptInterface fun openExternalUrl(url: String) { main.post { openExternal(url) } }
        @JavascriptInterface fun openFile() {
            main.post {
                try { openDoc.launch(arrayOf("application/pdf", "image/*", "video/*", "audio/*", "text/*")) } catch (_: Exception) { }
            }
        }
        @JavascriptInterface fun download(url: String) { main.post { this@MainActivity.onDownload(url, null, null, null) } }
        @JavascriptInterface fun downloadInfo(ids: String): String = this@MainActivity.downloadInfo(ids)
        @JavascriptInterface fun openDownload(id: String) { main.post { this@MainActivity.openDownload(id) } }
        @JavascriptInterface fun defaultStatus(): String = defaultStatusJson().toString()
        @JavascriptInterface fun requestDefault() { main.post { requestDefaultBrowser() } }
        @JavascriptInterface fun clearData(what: String) { main.post { this@MainActivity.clearData(what) } }
        @JavascriptInterface fun toast(msg: String) { this@MainActivity.toast(msg) }
        @JavascriptInterface fun info(): String = JSONObject()
            .put("version", versionName())
            .put("chrome", chromeVersion)
            .put("android", Build.VERSION.RELEASE)
            .toString()
    }
}
