package com.shopsomoy.ssbpapp

import android.Manifest
import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    companion object {
        @Volatile
        private var liveActivityRef: java.lang.ref.WeakReference<MainActivity>? = null

        fun notifyChatPushArrived(sessionId: Int) {
            val act = liveActivityRef?.get() ?: return
            act.runOnUiThread {
                if (act::webView.isInitialized) {
                    act.webView.evaluateJavascript("window.onNativeChatPush && window.onNativeChatPush($sessionId);", null)
                }
            }
        }
    }

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var printWebView: WebView? = null

    private val notifPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    private val fileChooserLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult
        if (res.resultCode == RESULT_OK && res.data != null) {
            val clip = res.data?.clipData
            if (clip != null && clip.itemCount > 0) {
                val uris = Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                cb.onReceiveValue(uris)
            } else if (res.data?.data != null) {
                cb.onReceiveValue(arrayOf(res.data!!.data!!))
            } else {
                cb.onReceiveValue(null)
            }
        } else {
            cb.onReceiveValue(null)
        }
    }

    private var pendingSoundEvent: String = "order"

    private val ringtoneLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == RESULT_OK && res.data != null) {
            @Suppress("DEPRECATION")
            val uri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                res.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri::class.java)
            } else {
                res.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
            }
            if (uri != null) {
                val ev = pendingSoundEvent
                val title = try {
                    RingtoneManager.getRingtone(this, uri)?.getTitle(this) ?: "কাস্টম সাউন্ড"
                } catch (_: Exception) { "কাস্টম সাউন্ড" }
                val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                prefs.edit()
                    .putString("sound_mode_$ev", "custom")
                    .putString("custom_sound_uri_$ev", uri.toString())
                    .putString("custom_sound_title_$ev", title)
                    .apply()
                OrderPollWorker.playChimeDirect(this, ev)
                val safeTitle = JSONObject.quote(title)
                val safeEv = JSONObject.quote(ev)
                webView.post {
                    webView.evaluateJavascript("window.onNativeSoundPicked && window.onNativeSoundPicked('custom', $safeTitle, $safeEv);", null)
                }
            }
        }
    }

    private val qrLauncher = registerForActivityResult(ScanContract()) { result ->
        if (result.contents != null) {
            val safe = JSONObject.quote(result.contents)
            webView.post {
                webView.evaluateJavascript("window.onNativeQrScanned && window.onNativeQrScanned($safe);", null)
            }
        } else {
            webView.post {
                webView.evaluateJavascript("window.onNativeQrCancelled && window.onNativeQrCancelled();", null)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#071647")
        OrderPollWorker.ensureChannel(this)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                window.decorView.postDelayed({
                    try { notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) } catch (_: Exception) {}
                }, 650)
            }
        }

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val ws: WebSettings = webView.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.databaseEnabled = true
        ws.allowFileAccess = false
        ws.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        ws.useWideViewPort = true
        ws.loadWithOverviewMode = true
        ws.cacheMode = WebSettings.LOAD_DEFAULT

        webView.addJavascriptInterface(NativeBridge(), "SSBPNative")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "image/*"
                    if (params?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                fileChooserLauncher.launch(Intent.createChooser(intent, "পণ্যের ছবি বাছাই করুন"))
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (url.startsWith("tel:") || url.startsWith("https://wa.me/") || url.startsWith("mailto:") || url.startsWith("whatsapp:")) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                    catch (_: Exception) { Toast.makeText(this@MainActivity, "অ্যাপটি ফোনে ইনস্টল নেই", Toast.LENGTH_SHORT).show() }
                    return true
                }
                if (!url.startsWith("https://appassets.androidplatform.net/")) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                    return true
                }
                return false
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("(function(){ return window.onNativeBack ? window.onNativeBack() : false; })();") { res ->
                    if (res != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })

        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        handleOpenTabIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleOpenTabIntent(intent)
    }

    private fun handleOpenTabIntent(intent: Intent?) {
        val tab = intent?.getStringExtra("open_tab") ?: return
        if (tab == "chat" && ::webView.isInitialized) {
            webView.postDelayed({
                webView.evaluateJavascript("window.onNativeOpenTab && window.onNativeOpenTab('chat');", null)
            }, 600)
        }
    }

    override fun onResume() {
        super.onResume()
        liveActivityRef = java.lang.ref.WeakReference(this)
        val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
        val hasChat = !(prefs.getString("chat_push_key", "") ?: "").isEmpty()
        val lastSync = prefs.getLong("fcm_last_sync_ms", 0L)
        val stale = (System.currentTimeMillis() - lastSync) > 12L * 3600L * 1000L
        if (!prefs.getBoolean("fcm_synced", false) || (hasChat && !prefs.getBoolean("chat_fcm_synced", false)) || stale) {
            prefs.edit().putLong("fcm_last_sync_ms", System.currentTimeMillis()).apply()
            syncFcmTokenNow()
        }
        if (::webView.isInitialized) {
            webView.postDelayed({
                webView.evaluateJavascript("window.onNativeResume && window.onNativeResume();", null)
            }, 300)
        }
    }

    private fun syncFcmTokenNow() {
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (task.isSuccessful) {
                    val tk = task.result ?: ""
                    if (tk.length > 20) {
                        val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                        prefs.edit().putString("fcm_token", tk).apply()
                        SsbpFirebaseMessagingService.uploadTokenToStore(applicationContext, tk)
                        SsbpFirebaseMessagingService.uploadTokenToChatStore(applicationContext, tk)
                        if (::webView.isInitialized) {
                            val safeTk = JSONObject.quote(tk)
                            webView.post {
                                webView.evaluateJavascript("window.onNativeFcmToken && window.onNativeFcmToken($safeTk);", null)
                            }
                        }
                    }
                }
            }
        } catch (_: Exception) {
            // Firebase not yet configured (google-services.json absent) — safely ignored
        }
    }

    private fun scheduleOrderPolling() {
        val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val req = PeriodicWorkRequestBuilder<OrderPollWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("ssbp_order_poll", ExistingPeriodicWorkPolicy.UPDATE, req)
    }

    inner class NativeBridge {
        @JavascriptInterface
        fun scanQr() {
            runOnUiThread {
                val options = ScanOptions()
                options.setCaptureActivity(PortraitCaptureActivity::class.java)
                options.setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                options.setPrompt("WP ড্যাশবোর্ডের QR কোডটি স্ক্যান করুন")
                options.setCameraId(0)
                options.setBeepEnabled(true)
                options.setOrientationLocked(true)
                qrLauncher.launch(options)
            }
        }

        @JavascriptInterface
        fun pickCustomSoundFor(eventType: String) {
            pendingSoundEvent = when (eventType) {
                "courier" -> "courier"
                "chat"    -> "chat"
                else      -> "order"
            }
            runOnUiThread {
                val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                val existing = prefs.getString("custom_sound_uri_$pendingSoundEvent", "") ?: ""
                val intent = Intent(RingtoneManager.ACTION_RINGTONE_PICKER).apply {
                    putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_NOTIFICATION)
                    putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "নোটিফিকেশন সাউন্ড বেছে নিন")
                    putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                    putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                    if (existing.isNotEmpty()) putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, Uri.parse(existing))
                }
                ringtoneLauncher.launch(intent)
            }
        }

        @JavascriptInterface
        fun setEventSound(eventType: String, mode: String) {
            val ev = when (eventType) {
                "courier" -> "courier"
                "chat"    -> "chat"
                else      -> "order"
            }
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString("sound_mode_$ev", mode).apply()
            if (mode != "silent") {
                runOnUiThread { OrderPollWorker.playChimeDirect(this@MainActivity, ev, 1) }
            }
        }

        @JavascriptInterface
        fun getSoundInfo(): String {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val obj = JSONObject()
            obj.put("orderMode", prefs.getString("sound_mode_order", "chime_2") ?: "chime_2")
            obj.put("orderTitle", prefs.getString("custom_sound_title_order", "") ?: "")
            obj.put("courierMode", prefs.getString("sound_mode_courier", "chime_3") ?: "chime_3")
            obj.put("courierTitle", prefs.getString("custom_sound_title_courier", "") ?: "")
            obj.put("chatMode", prefs.getString("sound_mode_chat", "chat_loud") ?: "chat_loud")
            obj.put("chatTitle", prefs.getString("custom_sound_title_chat", "") ?: "")
            return obj.toString()
        }

        @JavascriptInterface
        fun triggerChatAlert(title: String, body: String, urgentRepeat: Boolean) {
            runOnUiThread {
                OrderPollWorker.showOrderNotification(this@MainActivity, title, body, "chat", urgentRepeat)
            }
        }

        @JavascriptInterface
        fun playChatChime(repeatCount: Int) {
            val cnt = if (repeatCount > 1) 2 else 1
            runOnUiThread { OrderPollWorker.playChimeDirect(this@MainActivity, "chat", cnt) }
        }

        @JavascriptInterface
        fun getFcmToken(): String {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val cached = prefs.getString("fcm_token", "") ?: ""
            if (cached.length < 20) syncFcmTokenNow()
            return cached
        }

        @JavascriptInterface
        fun saveChatPushConfig(siteUrl: String, chatKey: String, newMsg: Boolean, liveHelp: Boolean, urgentRepeat: Boolean) {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString("chat_push_site", siteUrl.trimEnd('/'))
                .putString("chat_push_key", chatKey)
                .putBoolean("chat_alert_new_msg", newMsg)
                .putBoolean("chat_alert_live_help", liveHelp)
                .putBoolean("chat_alert_urgent_repeat", urgentRepeat)
                .apply()
            val tk = prefs.getString("fcm_token", "") ?: ""
            if (tk.length > 20) {
                SsbpFirebaseMessagingService.uploadTokenToChatStore(applicationContext, tk)
            } else {
                syncFcmTokenNow()
            }
        }

        @JavascriptInterface
        fun clearChatPushConfig() {
            getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE).edit()
                .remove("chat_push_site")
                .remove("chat_push_key")
                .putBoolean("chat_fcm_synced", false)
                .apply()
        }

        @JavascriptInterface
        fun printUrl(url: String, jobName: String) {
            runOnUiThread {
                try {
                    val dlg = android.app.Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen)
                    val root = android.widget.LinearLayout(this@MainActivity).apply {
                        orientation = android.widget.LinearLayout.VERTICAL
                        layoutParams = android.view.ViewGroup.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    }

                    val bar = android.widget.LinearLayout(this@MainActivity).apply {
                        orientation = android.widget.LinearLayout.HORIZONTAL
                        setBackgroundColor(Color.parseColor("#0b2a78"))
                        setPadding(24, 24, 24, 24)
                        gravity = android.view.Gravity.CENTER_VERTICAL
                    }

                    val titleTv = android.widget.TextView(this@MainActivity).apply {
                        text = "🖨️ প্রিন্ট প্রিভিউ"
                        setTextColor(Color.WHITE)
                        textSize = 16f
                        setTypeface(null, android.graphics.Typeface.BOLD)
                        layoutParams = android.widget.LinearLayout.LayoutParams(0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    }

                    val pwv = WebView(this@MainActivity).apply {
                        layoutParams = android.widget.LinearLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
                        )
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.useWideViewPort = true
                        settings.loadWithOverviewMode = true
                        settings.builtInZoomControls = true
                        settings.displayZoomControls = false
                        webViewClient = WebViewClient()
                    }
                    printWebView = pwv

                    val btnPrint = android.widget.Button(this@MainActivity).apply {
                        text = "🖨️ প্রিন্ট / PDF"
                        setBackgroundColor(Color.parseColor("#10b981"))
                        setTextColor(Color.WHITE)
                        setPadding(28, 12, 28, 12)
                        setOnClickListener {
                            try {
                                val pm = getSystemService(Context.PRINT_SERVICE) as android.print.PrintManager
                                val adapter = pwv.createPrintDocumentAdapter(jobName.ifEmpty { "SSBP-Print" })
                                pm.print(jobName.ifEmpty { "SSBP-Print" }, adapter, android.print.PrintAttributes.Builder()
                                    .setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4)
                                    .build())
                            } catch (_: Exception) {
                                Toast.makeText(this@MainActivity, "প্রিন্ট শুরু করা যায়নি", Toast.LENGTH_SHORT).show()
                            }
                        }
                    }

                    val btnBrowser = android.widget.Button(this@MainActivity).apply {
                        text = "🌐 ব্রাউজার"
                        setBackgroundColor(Color.parseColor("#1e40af"))
                        setTextColor(Color.WHITE)
                        setPadding(22, 12, 22, 12)
                        setOnClickListener {
                            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                        }
                    }

                    val btnClose = android.widget.Button(this@MainActivity).apply {
                        text = "✕"
                        setBackgroundColor(Color.parseColor("#dc2626"))
                        setTextColor(Color.WHITE)
                        setPadding(22, 12, 22, 12)
                        setOnClickListener { dlg.dismiss() }
                    }

                    bar.addView(titleTv)
                    bar.addView(btnPrint)
                    bar.addView(btnBrowser)
                    bar.addView(btnClose)
                    root.addView(bar)
                    root.addView(pwv)
                    dlg.setContentView(root)
                    dlg.setOnDismissListener { printWebView = null }
                    dlg.show()
                    pwv.loadUrl(url)
                } catch (_: Exception) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                }
            }
        }

        @JavascriptInterface
        fun openMonitorChannelSettings() {
            runOnUiThread {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val intent = Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
                            putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
                            putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, OrderMonitorService.MONITOR_CHANNEL_ID)
                        }
                        startActivity(intent)
                    }
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "App Notification Settings থেকে লাইভ মনিটর চ্যানেল লুকাতে পারবেন।", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun printHtml(html: String, jobName: String) {
            runOnUiThread {
                try {
                    val pwv = WebView(this@MainActivity)
                    pwv.settings.javaScriptEnabled = true
                    pwv.webViewClient = object : WebViewClient() {
                        override fun onPageFinished(view: WebView, url: String) {
                            val pm = getSystemService(Context.PRINT_SERVICE) as android.print.PrintManager
                            val adapter = view.createPrintDocumentAdapter(jobName.ifEmpty { "SSBP-Print" })
                            pm.print(jobName.ifEmpty { "SSBP-Print" }, adapter, android.print.PrintAttributes.Builder().build())
                        }
                    }
                    pwv.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "প্রিন্ট শুরু করা যায়নি", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun syncLastOrderId(oid: Int) {
            if (oid <= 0) return
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val prev = prefs.getInt("last_order_id", 0)
            if (oid > prev) prefs.edit().putInt("last_order_id", oid).apply()
        }

        @JavascriptInterface
        fun getLastOrderId(): Int {
            return getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE).getInt("last_order_id", 0)
        }

        @JavascriptInterface
        fun getNotifDiagnostics(): String {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
            val notifOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) nm.areNotificationsEnabled() else true
            val pm = getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
            val batOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) pm.isIgnoringBatteryOptimizations(packageName) else true
            val fcmTok = prefs.getString("fcm_token", "") ?: ""
            val obj = JSONObject()
            obj.put("notifGranted", notifOk)
            obj.put("batteryIgnored", batOk)
            obj.put("fcmReady", fcmTok.length > 20)
            obj.put("fcmSynced", prefs.getBoolean("fcm_synced", false))
            obj.put("siteDownAlert", prefs.getBoolean("alert_site_down", true))
            obj.put("lastOrderId", prefs.getInt("last_order_id", 0))
            obj.put("lastPollMs", prefs.getLong("last_poll_ms", 0L))
            return obj.toString()
        }

        @JavascriptInterface
        fun setSiteDownAlert(enabled: Boolean) {
            getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean("alert_site_down", enabled).apply()
        }

        @JavascriptInterface
        fun getSiteDownAlert(): Boolean {
            return getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean("alert_site_down", true)
        }

        @JavascriptInterface
        fun requestNotifPermission() {
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    try {
                        val intent = Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                            putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
                        }
                        startActivity(intent)
                    } catch (_: Exception) {}
                }
            }
        }

        @JavascriptInterface
        fun requestBatteryIgnore() {
            runOnUiThread {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        val intent = Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                        startActivity(intent)
                    }
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "ফোনের Battery Settings থেকে অ্যাপটি Unrestricted করে দিন।", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun triggerOrderNotificationFor(title: String, body: String, eventType: String) {
            runOnUiThread { OrderPollWorker.showOrderNotification(this@MainActivity, title, body, eventType) }
        }

        @JavascriptInterface
        fun saveAuthForAlerts(siteUrl: String, token: String, latestId: Int) {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val prevId = prefs.getInt("last_order_id", 0)
            prefs.edit()
                .putString("site_url", siteUrl)
                .putString("token", token)
                .putInt("last_order_id", if (latestId > prevId) latestId else prevId)
                .apply()
            scheduleOrderPolling()
            syncFcmTokenNow()
        }

        @JavascriptInterface
        fun setLiveMonitor(enabled: Boolean) {
            // Deprecated in v8.0 (zero-drain FCM replaces ForegroundService)
        }

        @JavascriptInterface
        fun savePushTopic(topic: String) {
            if (topic.isEmpty()) return
            getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putString("push_topic", topic).apply()
            syncFcmTokenNow()
        }

        @JavascriptInterface
        fun getLiveMonitor(): Boolean {
            return false
        }

        @JavascriptInterface
        fun copyImageToClipboard(url: String) {
            Thread {
                try {
                    val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    conn.connectTimeout = 10000
                    conn.readTimeout = 10000
                    val bytes = conn.inputStream.use { it.readBytes() }
                    conn.disconnect()
                    val file = java.io.File(cacheDir, "ssbp_clip_img.jpg")
                    file.writeBytes(bytes)
                    val uri = androidx.core.content.FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", file)
                    runOnUiThread {
                        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        cm.setPrimaryClip(ClipData.newUri(contentResolver, "Product Image", uri))
                        Toast.makeText(this@MainActivity, "ছবি ক্লিপবোর্ডে কপি হয়েছে ✓", Toast.LENGTH_SHORT).show()
                    }
                } catch (_: Exception) {
                    runOnUiThread {
                        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        cm.setPrimaryClip(ClipData.newPlainText("Image URL", url))
                        Toast.makeText(this@MainActivity, "ছবির লিংক কপি হয়েছে ✓", Toast.LENGTH_SHORT).show()
                    }
                }
            }.start()
        }

        @JavascriptInterface
        fun downloadImage(url: String, title: String) {
            runOnUiThread {
                try {
                    val req = android.app.DownloadManager.Request(Uri.parse(url))
                        .setTitle(title.ifEmpty { "SSBP-Product.jpg" })
                        .setDescription("ছবি ডাউনলোড হচ্ছে...")
                        .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "SSBP_${System.currentTimeMillis()}.jpg")
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                    dm.enqueue(req)
                    Toast.makeText(this@MainActivity, "ছবি সেভ হচ্ছে (Downloads) ✓", Toast.LENGTH_SHORT).show()
                } catch (_: Exception) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                }
            }
        }

        @JavascriptInterface
        fun saveAlertPrefs(newOrder: Boolean, incomplete: Boolean, courier: Boolean) {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean("alert_new_order", newOrder)
                .putBoolean("alert_incomplete", incomplete)
                .putBoolean("alert_courier", courier)
                .apply()
            if (newOrder || incomplete || courier) scheduleOrderPolling()
            else WorkManager.getInstance(this@MainActivity).cancelUniqueWork("ssbp_order_poll")
        }

        @JavascriptInterface
        fun clearAuthForAlerts() {
            getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
            WorkManager.getInstance(this@MainActivity).cancelUniqueWork("ssbp_order_poll")
            runOnUiThread { OrderMonitorService.stop(this@MainActivity) }
        }

        @JavascriptInterface
        fun triggerOrderNotification(title: String, body: String) {
            runOnUiThread { OrderPollWorker.showOrderNotification(this@MainActivity, title, body) }
        }

        @JavascriptInterface
        fun playChime() {
            runOnUiThread { OrderPollWorker.playChimeDirect(this@MainActivity) }
        }

        @JavascriptInterface
        fun setStatusBarColor(hex: String) {
            runOnUiThread {
                try { window.statusBarColor = Color.parseColor(hex) } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun openExternal(url: String) {
            runOnUiThread {
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                catch (_: Exception) { Toast.makeText(this@MainActivity, "লিংক ওপেন করা যায়নি", Toast.LENGTH_SHORT).show() }
            }
        }

        @SuppressLint("SetJavaScriptEnabled")
        @JavascriptInterface
        fun openInAppBrowser(url: String, title: String) {
            runOnUiThread {
                try {
                    val dlg = android.app.Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen)
                    val root = android.widget.LinearLayout(this@MainActivity).apply {
                        orientation = android.widget.LinearLayout.VERTICAL
                        layoutParams = android.view.ViewGroup.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    }

                    val bar = android.widget.LinearLayout(this@MainActivity).apply {
                        orientation = android.widget.LinearLayout.HORIZONTAL
                        setBackgroundColor(Color.parseColor("#0b2a78"))
                        setPadding(18, 18, 18, 18)
                        gravity = android.view.Gravity.CENTER_VERTICAL
                    }

                    val wv = WebView(this@MainActivity).apply {
                        layoutParams = android.widget.LinearLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
                        )
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.databaseEnabled = true
                        settings.useWideViewPort = true
                        settings.loadWithOverviewMode = true
                        settings.builtInZoomControls = true
                        settings.displayZoomControls = false
                        android.webkit.CookieManager.getInstance().setAcceptCookie(true)
                        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                        webViewClient = WebViewClient()
                    }

                    val btnBack = android.widget.Button(this@MainActivity).apply {
                        text = "‹"
                        setBackgroundColor(Color.parseColor("#1e3a8a"))
                        setTextColor(Color.WHITE)
                        setPadding(18, 8, 18, 8)
                        setOnClickListener { if (wv.canGoBack()) wv.goBack() else dlg.dismiss() }
                    }

                    val titleTv = android.widget.TextView(this@MainActivity).apply {
                        text = title.ifEmpty { "WP ড্যাশবোর্ড" }
                        setTextColor(Color.WHITE)
                        textSize = 15f
                        setTypeface(null, android.graphics.Typeface.BOLD)
                        setPadding(16, 0, 8, 0)
                        layoutParams = android.widget.LinearLayout.LayoutParams(0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    }

                    val btnExt = android.widget.Button(this@MainActivity).apply {
                        text = "🌐 ব্রাউজার"
                        setBackgroundColor(Color.parseColor("#059669"))
                        setTextColor(Color.WHITE)
                        setPadding(18, 8, 18, 8)
                        setOnClickListener {
                            val cur = wv.url ?: url
                            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(cur))) } catch (_: Exception) {}
                        }
                    }

                    val btnClose = android.widget.Button(this@MainActivity).apply {
                        text = "✕"
                        setBackgroundColor(Color.parseColor("#dc2626"))
                        setTextColor(Color.WHITE)
                        setPadding(18, 8, 18, 8)
                        setOnClickListener { dlg.dismiss() }
                    }

                    bar.addView(btnBack)
                    bar.addView(titleTv)
                    bar.addView(btnExt)
                    bar.addView(btnClose)
                    root.addView(bar)
                    root.addView(wv)
                    dlg.setContentView(root)
                    dlg.setOnKeyListener { _, keyCode, event ->
                        if (keyCode == android.view.KeyEvent.KEYCODE_BACK && event.action == android.view.KeyEvent.ACTION_UP && wv.canGoBack()) {
                            wv.goBack()
                            true
                        } else false
                    }
                    dlg.show()
                    wv.loadUrl(url)
                } catch (_: Exception) {
                    openExternal(url)
                }
            }
        }

        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("SSBP", text))
            }
        }

        @JavascriptInterface
        fun getDeviceName(): String {
            return "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        }

        // ==================== HARDWARE-BACKED SECURE STORAGE (SS AI CHAT KEY) ====================

        @JavascriptInterface
        fun saveSecureKey(key: String, value: String): Boolean {
            if (key.isEmpty()) return false
            return try {
                val enc = encryptSecret(value)
                getSharedPreferences("ssbp_secure_store", Context.MODE_PRIVATE)
                    .edit().putString("sec_$key", enc).apply()
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun getSecureKey(key: String): String {
            if (key.isEmpty()) return ""
            return try {
                val raw = getSharedPreferences("ssbp_secure_store", Context.MODE_PRIVATE)
                    .getString("sec_$key", "") ?: ""
                if (raw.isEmpty()) "" else decryptSecret(raw)
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun deleteSecureKey(key: String) {
            if (key.isEmpty()) return
            getSharedPreferences("ssbp_secure_store", Context.MODE_PRIVATE)
                .edit().remove("sec_$key").apply()
        }

        // ==================== CORS-FREE NATIVE HTTP BRIDGE (SS AI CHAT API) ====================

        @JavascriptInterface
        fun nativeHttp(reqId: String, method: String, url: String, headersJson: String, body: String) {
            Thread {
                val resObj = JSONObject()
                try {
                    val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    val m = method.uppercase().ifEmpty { "GET" }
                    conn.requestMethod = m
                    conn.connectTimeout = 12000
                    conn.readTimeout = 20000
                    conn.useCaches = false
                    conn.setRequestProperty("Cache-Control", "no-store, no-cache, must-revalidate")
                    conn.setRequestProperty("Pragma", "no-cache")
                    conn.setRequestProperty("Accept", "application/json")
                    if (headersJson.isNotEmpty()) {
                        try {
                            val hObj = JSONObject(headersJson)
                            val keys = hObj.keys()
                            while (keys.hasNext()) {
                                val k = keys.next()
                                conn.setRequestProperty(k, hObj.optString(k, ""))
                            }
                        } catch (_: Exception) {}
                    }
                    if ((m == "POST" || m == "PUT" || m == "PATCH") && body.isNotEmpty()) {
                        conn.doOutput = true
                        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                        conn.outputStream.use { os -> os.write(body.toByteArray(Charsets.UTF_8)) }
                    }
                    val code = conn.responseCode
                    val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                    val respText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    conn.disconnect()
                    resObj.put("ok", code in 200..299)
                    resObj.put("status", code)
                    resObj.put("body", respText)
                } catch (e: Exception) {
                    resObj.put("ok", false)
                    resObj.put("status", 0)
                    resObj.put("error", e.message ?: "নেটওয়ার্ক সংযোগ ব্যর্থ")
                    resObj.put("body", "")
                }
                val safeId = JSONObject.quote(reqId)
                val safeRes = JSONObject.quote(resObj.toString())
                webView.post {
                    webView.evaluateJavascript("window.__ssbpNativeHttpDone && window.__ssbpNativeHttpDone($safeId, $safeRes);", null)
                }
            }.start()
        }

        // ==================== CORS-FREE MULTIPART IMAGE UPLOAD (SS AI CHAT v3.1+) ====================

        @JavascriptInterface
        fun nativeHttpUploadBase64(
            reqId: String,
            url: String,
            headersJson: String,
            fieldName: String,
            fileName: String,
            mimeType: String,
            base64Data: String,
            extraFieldsJson: String
        ) {
            Thread {
                val resObj = JSONObject()
                try {
                    val boundary = "----SSBPBoundary${System.currentTimeMillis()}"
                    val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    conn.requestMethod = "POST"
                    conn.connectTimeout = 15000
                    conn.readTimeout = 25000
                    conn.useCaches = false
                    conn.doOutput = true
                    conn.setRequestProperty("Cache-Control", "no-store, no-cache")
                    conn.setRequestProperty("Accept", "application/json")
                    conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                    if (headersJson.isNotEmpty()) {
                        try {
                            val hObj = JSONObject(headersJson)
                            val keys = hObj.keys()
                            while (keys.hasNext()) {
                                val k = keys.next()
                                conn.setRequestProperty(k, hObj.optString(k, ""))
                            }
                        } catch (_: Exception) {}
                    }
                    val imgBytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT)
                    val crlf = "\r\n"
                    conn.outputStream.use { os ->
                        if (extraFieldsJson.isNotEmpty()) {
                            try {
                                val exObj = JSONObject(extraFieldsJson)
                                val keys = exObj.keys()
                                while (keys.hasNext()) {
                                    val k = keys.next()
                                    val v = exObj.optString(k, "")
                                    os.write("--$boundary$crlf".toByteArray(Charsets.UTF_8))
                                    os.write("Content-Disposition: form-data; name=\"$k\"$crlf$crlf".toByteArray(Charsets.UTF_8))
                                    os.write(v.toByteArray(Charsets.UTF_8))
                                    os.write(crlf.toByteArray(Charsets.UTF_8))
                                }
                            } catch (_: Exception) {}
                        }
                        val safeFn = fileName.ifEmpty { "photo.jpg" }.replace("\"", "")
                        val safeMime = mimeType.ifEmpty { "image/jpeg" }
                        val safeField = fieldName.ifEmpty { "image" }
                        os.write("--$boundary$crlf".toByteArray(Charsets.UTF_8))
                        os.write("Content-Disposition: form-data; name=\"$safeField\"; filename=\"$safeFn\"$crlf".toByteArray(Charsets.UTF_8))
                        os.write("Content-Type: $safeMime$crlf$crlf".toByteArray(Charsets.UTF_8))
                        os.write(imgBytes)
                        os.write("$crlf--$boundary--$crlf".toByteArray(Charsets.UTF_8))
                        os.flush()
                    }
                    val code = conn.responseCode
                    val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                    val respText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    conn.disconnect()
                    resObj.put("ok", code in 200..299)
                    resObj.put("status", code)
                    resObj.put("body", respText)
                } catch (e: Exception) {
                    resObj.put("ok", false)
                    resObj.put("status", 0)
                    resObj.put("error", e.message ?: "ছবি আপলোড ব্যর্থ হয়েছে")
                    resObj.put("body", "")
                }
                val safeId = JSONObject.quote(reqId)
                val safeRes = JSONObject.quote(resObj.toString())
                webView.post {
                    webView.evaluateJavascript("window.__ssbpNativeHttpDone && window.__ssbpNativeHttpDone($safeId, $safeRes);", null)
                }
            }.start()
        }
    }

    private fun getOrCreateAesKey(): javax.crypto.SecretKey {
        val ks = java.security.KeyStore.getInstance("AndroidKeyStore")
        ks.load(null)
        val alias = "ssbp_secure_aes_v1"
        val existing = ks.getKey(alias, null) as? javax.crypto.SecretKey
        if (existing != null) return existing
        val kg = javax.crypto.KeyGenerator.getInstance(
            android.security.keystore.KeyProperties.KEY_ALGORITHM_AES,
            "AndroidKeyStore"
        )
        val spec = android.security.keystore.KeyGenParameterSpec.Builder(
            alias,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        kg.init(spec)
        return kg.generateKey()
    }

    private fun encryptSecret(plain: String): String {
        return try {
            val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, getOrCreateAesKey())
            val iv = cipher.iv
            val ct = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            "gcm:" + android.util.Base64.encodeToString(iv, android.util.Base64.NO_WRAP) + ":" +
                android.util.Base64.encodeToString(ct, android.util.Base64.NO_WRAP)
        } catch (_: Exception) {
            "b64:" + android.util.Base64.encodeToString(plain.toByteArray(Charsets.UTF_8), android.util.Base64.NO_WRAP)
        }
    }

    private fun decryptSecret(stored: String): String {
        return try {
            if (stored.startsWith("gcm:")) {
                val parts = stored.split(":")
                val iv = android.util.Base64.decode(parts[1], android.util.Base64.NO_WRAP)
                val ct = android.util.Base64.decode(parts[2], android.util.Base64.NO_WRAP)
                val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(javax.crypto.Cipher.DECRYPT_MODE, getOrCreateAesKey(), javax.crypto.spec.GCMParameterSpec(128, iv))
                String(cipher.doFinal(ct), Charsets.UTF_8)
            } else if (stored.startsWith("b64:")) {
                String(android.util.Base64.decode(stored.substring(4), android.util.Base64.NO_WRAP), Charsets.UTF_8)
            } else {
                stored
            }
        } catch (_: Exception) {
            ""
        }
    }
}
