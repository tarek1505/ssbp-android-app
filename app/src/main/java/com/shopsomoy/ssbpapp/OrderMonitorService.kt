package com.shopsomoy.ssbpapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import java.util.concurrent.Executors

/**
 * Lightweight Foreground Service for REAL-TIME (~12s) new order, incomplete order,
 * and courier status notifications even when the app is minimized or screen is off.
 */
class OrderMonitorService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var running = false

    private val pollTask = object : Runnable {
        override fun run() {
            if (!running) return
            executor.execute {
                OrderPollWorker.pollOnce(applicationContext)
            }
            handler.postDelayed(this, 15_000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        ensureMonitorChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            running = false
            handler.removeCallbacks(pollTask)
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
            .setContentTitle("SS Business Pro লাইভ মনিটর")
            .setContentText("নতুন অর্ডার ও কুরিয়ার আপডেটের জন্য সক্রিয় আছে")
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
            handler.removeCallbacks(pollTask)
            handler.postDelayed(pollTask, 4_000L)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(pollTask)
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
            if (!prefs.getBoolean("live_monitor_on", false)) return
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
