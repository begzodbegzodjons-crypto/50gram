package uz.gram50.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

/**
 * 50gram Android — to'liq ekranli WebView ilovasi.
 *  - Kamera/mikrofon ruxsatlari (WebRTC video qo'ng'iroqlar uchun)
 *  - Fayl tanlash (chat/feed'ga media yuklash)
 *  - Yuklab olishlar (DownloadManager)
 *  - Tashqi havolalar brauzerda ochiladi
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var progress: ProgressBar
    private lateinit var splash: LinearLayout
    private var loadedOnce = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null

    companion object {
        private const val HOME = "https://50gram.uz/app/chats"
        private const val START = "https://50gram.uz/"
        private const val FILE_CHOOSER = 4201
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        goFullscreen()

        val root = FrameLayout(this).apply { setBackgroundColor(0xFF080B0F.toInt()) }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            progress = 5
        }

        // SPLASH: logo markazda — sahifa yuklanguncha ko'rinadi (oq ekran yo'q)
        splash = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = android.view.Gravity.CENTER
            setBackgroundColor(0xFF080B0F.toInt())
            val logo = ImageView(context).apply {
                setImageResource(R.drawable.splash_logo)
                adjustViewBounds = true
            }
            val lp = LinearLayout.LayoutParams(dp(150), dp(150)); lp.bottomMargin = dp(18)
            addView(logo, lp)
            val name = TextView(context).apply {
                text = "50gram yuklanmoqda…"
                textSize = 14f
                setTextColor(0xFF94A5B0.toInt())
            }
            addView(name)
        }
        web = WebView(this).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = true
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                javaScriptCanOpenWindowsAutomatically = true
                setSupportZoom(false)
                builtInZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    safeBrowsingEnabled = true
                }
                userAgentString = settings.userAgentString + " Gram50Android/2.0"
            }
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            setBackgroundColor(0xFF080B0F.toInt())
        }

        // Status-bar va ekran cutout'i ostida kontent qolmasligi uchun insets padding
        root.setOnApplyWindowInsetsListener { v, ins ->
            var top = ins.systemWindowInsetTop
            var bottom = ins.systemWindowInsetBottom
            if (android.os.Build.VERSION.SDK_INT >= 28) {
                val cut = ins.displayCutout
                if (cut != null) {
                    top = maxOf(top, cut.safeInsetTop)
                    bottom = maxOf(bottom, cut.safeInsetBottom)
                }
            }
            v.setPadding(0, top, 0, bottom)
            ins
        }

        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        root.addView(progress, FrameLayout.LayoutParams(-1, dp(2)).apply { topMargin = 0 })
        root.addView(splash, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)

        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(web, true) }

        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                if (!loadedOnce) {
                    loadedOnce = true
                    splash.animate().alpha(0f).setDuration(260).withEndAction { splash.visibility = View.GONE }.start()
                }
            }

            override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) showError("Internet aloqasi yo'q yoki server javob bermadi")
            }

            override fun onReceivedSslError(view: WebView, handler: android.webkit.SslErrorHandler, error: android.net.http.SslError) {
                handler.cancel()
                showError("Xavfsizlik sertifikati xatosi")
            }

            /** Render jarayoni qulasa — ilova yopilmaydi, aktivlik qayta yaratiladi. */
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                runOnUiThread {
                    try { view.destroy() } catch (_: Exception) { }
                    recreate()
                }
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                val host = request.url.host ?: ""
                if (host.endsWith("50gram.uz")) return false
                // tashqi havola → brauzer
                return try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))); true } catch (_: ActivityNotFoundException) { true }
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility = if (newProgress >= 99) View.GONE else View.VISIBLE
            }
            override fun onPermissionRequest(request: PermissionRequest) {
                // kamera/mikrofon: WebRTC qo'ng'iroqlar uchun darhol beriladi (tizim ruxsati so'raladi)
                pendingPermission = request
                val needed = mutableListOf<String>()
                if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
                    checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    needed += android.Manifest.permission.CAMERA
                }
                if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                    checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    needed += android.Manifest.permission.RECORD_AUDIO
                }
                if (needed.isEmpty()) request.grant(request.resources)
                else requestPermissions(needed.toTypedArray(), 100)
            }
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    val intent = params.createIntent()
                    intent.addCategory(Intent.CATEGORY_OPENABLE)
                    startActivityForResult(Intent.createChooser(intent, "Fayl tanlang"), FILE_CHOOSER)
                    true
                } catch (e: Exception) {
                    filePathCallback = null
                    false
                }
            }
        }

        web.setDownloadListener { url, _, _, mime, _ ->
            try {
                val req = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mime)
                    addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "50gram-${System.currentTimeMillis()}")
                }
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
            } catch (_: Exception) { }
        }

        // Eski WebView (Chrome < 90) zamonaviy JS sintaksisini o'qiy olmaydi → oq ekran o'rniga ogohlantirish
        val chromeMajor = Regex("Chrome/(\\d+)").find(web.settings.userAgentString)?.groupValues?.get(1)?.toIntOrNull() ?: 0
        if (chromeMajor in 1 until 90) {
            showError("Telefoningizdagi WebView juda eski (Chrome $chromeMajor). Iltimos, Google Play'dan \"Android System WebView\" ni yangilang yoki brauzerda oching.")
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl(if (intent?.data != null) intent.data.toString() else START)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, results)
        if (requestCode == 100) {
            val p = pendingPermission
            pendingPermission = null
            if (p != null) {
                val granted = results.isNotEmpty() && results.all { it == android.content.pm.PackageManager.PERMISSION_GRANTED }
                if (granted) p.grant(p.resources) else p.deny()
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_CHOOSER) {
            val cb = filePathCallback
            filePathCallback = null
            if (cb == null) return
            if (resultCode != RESULT_OK) { cb.onReceiveValue(null); return }
            val uri = data?.data
            cb.onReceiveValue(if (uri != null) WebChromeClient.FileChooserParams.parseResult(resultCode, data) else null)
        }
    }

    private fun showError(message: String) {
        runOnUiThread {
            splash.visibility = View.VISIBLE
            splash.alpha = 1f
            splash.removeAllViews()
            val icon = ImageView(this).apply { setImageResource(R.drawable.splash_logo); adjustViewBounds = true }
            splash.addView(icon, LinearLayout.LayoutParams(dp(110), dp(110)).apply { bottomMargin = dp(16) })
            val txt = TextView(this).apply { text = message; textSize = 13f; setTextColor(0xFFEAF2F4.toInt()); gravity = android.view.Gravity.CENTER; setPadding(dp(32), 0, dp(32), dp(10)) }
            splash.addView(txt)
            val retry = TextView(this).apply {
                text = "QAYTA URINISH"
                textSize = 14f
                setTextColor(0xFF04120E.toInt())
                setBackgroundColor(0xFF14C8A0.toInt())
                setPadding(dp(26), dp(10), dp(26), dp(10))
                gravity = android.view.Gravity.CENTER
                setOnClickListener { splash.visibility = View.GONE; web.reload() }
            }
            splash.addView(retry)
            val browser = TextView(this).apply {
                text = "Brauzerda ochish"
                textSize = 12f
                setTextColor(0xFF94A5B0.toInt())
                gravity = android.view.Gravity.CENTER
                setPadding(0, dp(12), 0, 0)
                setOnClickListener {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(START))) } catch (_: Exception) { }
                }
            }
            splash.addView(browser)
        }
    }

    private fun goFullscreen() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) goFullscreen()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val url: String? = web.url
        when {
            web.canGoBack() -> web.goBack()
            url != null && !url.startsWith(HOME) && !url.equals(START, ignoreCase = true) -> web.loadUrl(HOME)
            else -> super.onBackPressed()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }
    override fun onPause() { super.onPause(); web.onPause() }
    override fun onResume() { super.onResume(); web.onResume(); web.resumeTimers() }
    override fun onDestroy() { web.destroy(); super.onDestroy() }
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
