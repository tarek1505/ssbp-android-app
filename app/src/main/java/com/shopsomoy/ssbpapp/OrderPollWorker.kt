package com.shopsomoy.ssbpapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class OrderPollWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean("alerts_enabled", true)
        val siteUrl = prefs.getString("site_url", "") ?: ""
        val token   = prefs.getString("token", "") ?: ""
        val lastId  = prefs.getInt("last_order_id", 0)

        if (!enabled || siteUrl.isEmpty() || token.isEmpty()) {
            return Result.success()
        }

        try {
            val url = URL("$siteUrl/wp-json/ssbp-app/v1/orders/latest")
            val conn = url.openConnection() as HttpURLConnection
            conn.requestMethod = "GET"
            conn.connectTimeout = 12000
            conn.readTimeout = 12000
            conn.setRequestProperty("X-SSBP-Token", token)
            conn.setRequestProperty("Authorization", "Bearer $token")

            if (conn.responseCode == 200) {
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                val json = JSONObject(text)
                val latestId = json.optInt("latest_id", 0)
                if (latestId > 0) {
                    if (lastId > 0 && latestId > lastId) {
                        val customer = json.optString("latest_customer", "নতুন কাস্টমার")
                        val total = json.optInt("latest_total", 0)
                        showOrderNotification(
                            applicationContext,
                            "🎉 নতুন অর্ডার #$latestId",
                            "$customer — ৳$total"
                        )
                    }
                    prefs.edit().putInt("last_order_id", latestId).apply()
                }
            }
            conn.disconnect()
        } catch (_: Exception) {
            return Result.retry()
        }
        return Result.success()
    }

    companion object {
        const val PREFS_NAME = "ssbp_app_prefs"
        const val CHANNEL_ID = "ssbp_new_orders_v2"

        fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                    val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                    val attrs = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    val ch = NotificationChannel(CHANNEL_ID, "নতুন অর্ডার অ্যালার্ট", NotificationManager.IMPORTANCE_HIGH).apply {
                        description = "নতুন অর্ডার এলে সাউন্ডসহ নোটিফিকেশন"
                        enableVibration(true)
                        vibrationPattern = longArrayOf(0, 350, 150, 350)
                        setSound(soundUri, attrs)
                    }
                    nm.createNotificationChannel(ch)
                }
            }
        }

        fun showOrderNotification(ctx: Context, title: String, body: String) {
            ensureChannel(ctx)
            val intent = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pi = PendingIntent.getActivity(ctx, 1001, intent, piFlags)
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

            val notif = NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSound(soundUri)
                .setVibrate(longArrayOf(0, 350, 150, 350))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()

            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify((System.currentTimeMillis() % 100000).toInt(), notif)
        }
    }
}
