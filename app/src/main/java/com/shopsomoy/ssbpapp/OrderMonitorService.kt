package com.shopsomoy.ssbpapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * True Real-Time Push Listener (v7.0):
 * Maintains a single lightweight HTTP streaming push connection to the store's
 * unique private topic (ntfy.sh/<secret_topic>/json) for 1-2 second instant
 * New Order notifications + cash sound (same speed as WooCommerce FCM!),
 * with automatic reconnect and poll catch-up.
 */
class OrderMonitorService : Service() {

    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var running = false
    @Volatile private var activeConn: HttpURLConnection? = null

    override fun onCreate() {
        super.onCreate()
        ensureMonitorChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            running = false
            try { activeConn?.disconnect() } catch (_: Exception) {}
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val openIntent = Intent(this, MainActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pi = PendingIntent.getActivity(this, 2001, openIntent, piFlags)

        val notif = NotificationCompat.Builder(this, MONITOR_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("SS Business Pro")
            .setContentText("রিয়েল-টাইম অর্ডার অ্যালার্ট সক্রিয় আছে")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(MONITOR_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(MONITOR_NOTIF_ID, notif)
        }

        if (!running) {
            running = true
            executor.execute { runPushLoop() }
        }
        return START_STICKY
    }

    private fun runPushLoop() {
        while (running) {
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val topic = prefs.getString("push_topic", "") ?: ""
            if (topic.isEmpty()) {
                // Fallback lightweight poll if topic not synced yet
                OrderPollWorker.pollOnce(applicationContext)
                try { Thread.sleep(20_000L) } catch (_: Exception) { break }
                continue
            }

            try {
                // Quick catch-up poll on connect
                OrderPollWorker.pollOnce(applicationContext)

                val url = URL("https://ntfy.sh/$topic/json")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 0 // Keep persistent push stream open
                    setRequestProperty("Accept", "application/x-ndjson")
                }
                activeConn = conn

                if (conn.responseCode == 200) {
                    val reader = BufferedReader(InputStreamReader(conn.inputStream))
                    while (running) {
                        val line = reader.readLine() ?: break
                        if (line.isBlank()) continue
                        handlePushLine(line)
                    }
                    try { reader.close() } catch (_: Exception) {}
                }
                try { conn.disconnect() } catch (_: Exception) {}
            } catch (_: Exception) {
                // Reconnect cleanly after brief pause
            }

            if (running) {
                try { Thread.sleep(5_000L) } catch (_: Exception) { break }
            }
        }
    }

    private fun handlePushLine(line: String) {
        try {
            val outer = JSONObject(line)
            if (outer.optString("event") != "message") return
            val msgStr = outer.optString("message", "")
            if (msgStr.isEmpty()) return
            val payload = JSONObject(msgStr)
            if (payload.optString("event") != "new_order") return

            val oid = payload.optInt("id", 0)
            val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val onOrder = prefs.getBoolean("alert_new_order", true)
            val lastOid = prefs.getInt("last_order_id", 0)

            if (oid > 0 && oid > lastOid) {
                prefs.edit().putInt("last_order_id", oid).putLong("last_poll_ms", System.currentTimeMillis()).apply()
                if (onOrder) {
                    val customer = payload.optString("customer", "কাস্টমার")
                    val total = payload.optInt("total", 0)
                    OrderPollWorker.showOrderNotification(
                        applicationContext,
                        "🎉 নতুন অর্ডার #$oid",
                        "$customer — ৳$total",
                        "order"
                    )
                }
            }
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        running = false
        try { activeConn?.disconnect() } catch (_: Exception) {}
        executor.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureMonitorChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(MONITOR_CHANNEL_ID) == null) {
                val ch = NotificationChannel(MONITOR_CHANNEL_ID, "লাইভ অর্ডার মনিটর (ব্যাকগ্রাউন্ড)", NotificationManager.IMPORTANCE_MIN).apply {
                    setSound(null, null)
                    enableVibration(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    companion object {
        const val MONITOR_CHANNEL_ID = "ssbp_live_monitor_silent"
        const val MONITOR_NOTIF_ID = 7701
        const val ACTION_START = "com.shopsomoy.ssbpapp.START_MONITOR"
        const val ACTION_STOP = "com.shopsomoy.ssbpapp.STOP_MONITOR"

        fun start(ctx: Context) {
            val prefs = ctx.getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            if (!prefs.getBoolean("live_monitor_on", true)) return
            val site = prefs.getString("site_url", "") ?: ""
            val tok = prefs.getString("token", "") ?: ""
            if (site.isEmpty() || tok.isEmpty()) return

            val i = Intent(ctx, OrderMonitorService::class.java).apply { action = ACTION_START }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i)
                else ctx.startService(i)
            } catch (_: Exception) {}
        }

        fun stop(ctx: Context) {
            val i = Intent(ctx, OrderMonitorService::class.java).apply { action = ACTION_STOP }
            try { ctx.startService(i) } catch (_: Exception) {}
        }
    }
}
