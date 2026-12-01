package com.shopsomoy.ssbpapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class OrderPollWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val siteUrl = prefs.getString("site_url", "") ?: ""
        val token   = prefs.getString("token", "") ?: ""
        if (siteUrl.isEmpty() || token.isEmpty()) return Result.success()

        val onOrder   = prefs.getBoolean("alert_new_order", true)
        val onInc     = prefs.getBoolean("alert_incomplete", true)
        val onCourier = prefs.getBoolean("alert_courier", true)
        val lastOid   = prefs.getInt("last_order_id", 0)
        val lastIncId = prefs.getInt("last_inc_id", 0)

        try {
            val url = URL("$siteUrl/wp-json/ssbp-app/v1/alerts/poll")
            val conn = url.openConnection() as HttpURLConnection
            conn.requestMethod = "GET"
            conn.connectTimeout = 12000
            conn.readTimeout = 12000
            conn.setRequestProperty("X-SSBP-Token", token)
            conn.setRequestProperty("Authorization", "Bearer $token")

            if (conn.responseCode == 200) {
                val json = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                val lo = json.optJSONObject("latest_order")
                if (lo != null) {
                    val oid = lo.optInt("id", 0)
                    if (onOrder && lastOid > 0 && oid > lastOid) {
                        showOrderNotification(
                            applicationContext,
                            "🎉 নতুন অর্ডার #$oid",
                            "${lo.optString("customer", "কাস্টমার")} — ৳${lo.optInt("total", 0)}"
                        )
                    }
                    if (oid > 0) prefs.edit().putInt("last_order_id", oid).apply()
                }
                val li = json.optJSONObject("latest_incomplete")
                if (li != null) {
                    val iid = li.optInt("id", 0)
                    if (onInc && lastIncId > 0 && iid > lastIncId) {
                        showOrderNotification(
                            applicationContext,
                            "💬 নতুন অসম্পূর্ণ অর্ডার #$iid",
                            "${li.optString("customer", "কাস্টমার")} (${li.optString("phone", "")})"
                        )
                    }
                    if (iid > 0) prefs.edit().putInt("last_inc_id", iid).apply()
                }
                if (onCourier) {
                    val evs = json.optJSONArray("courier_events")
                    val seen = prefs.getString("seen_courier_keys", "") ?: ""
                    if (evs != null && evs.length() > 0) {
                        val first = evs.getJSONObject(0)
                        val key = first.optString("key", "")
                        if (key.isNotEmpty() && !seen.contains(key)) {
                            if (seen.isNotEmpty()) {
                                showOrderNotification(
                                    applicationContext,
                                    "🚚 কুরিয়ার আপডেট #${first.optInt("id")}",
                                    "${first.optString("customer")} — ${first.optString("status")}"
                                )
                            }
                            prefs.edit().putString("seen_courier_keys", "$seen|$key".takeLast(400)).apply()
                        }
                    }
                }
            }
            conn.disconnect()
        } catch (_: Exception) {
            return Result.retry()
        }
        return Result.success()
    }

    companion object {
        const val PREFS_NAME = "ssbp_app_prefs_v3"
        const val CHANNEL_ID = "ssbp_alerts_v4_cash"

        fun selectedSoundUri(ctx: Context): Uri {
            val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val mode = prefs.getString("sound_mode", "chime_1") ?: "chime_1"
            if (mode == "custom") {
                val uriStr = prefs.getString("custom_sound_uri", "") ?: ""
                if (uriStr.isNotEmpty()) return Uri.parse(uriStr)
            }
            val resId = when (mode) {
                "chime_2" -> R.raw.chime_cash_2
                "chime_3" -> R.raw.chime_cash_3
                else      -> R.raw.chime_cash_1
            }
            return Uri.parse("android.resource://${ctx.packageName}/$resId")
        }

        fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                    val attrs = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    val defaultUri = Uri.parse("android.resource://${ctx.packageName}/${R.raw.chime_cash_1}")
                    val ch = NotificationChannel(CHANNEL_ID, "SS Business Pro ক্যাশ অ্যালার্ট", NotificationManager.IMPORTANCE_HIGH).apply {
                        description = "নতুন অর্ডার ও কুরিয়ার নোটিফিকেশন (সাউন্ডসহ)"
                        enableVibration(true)
                        vibrationPattern = longArrayOf(0, 260, 110, 260)
                        setSound(defaultUri, attrs)
                    }
                    nm.createNotificationChannel(ch)
                }
            }
        }

        fun playChimeDirect(ctx: Context) {
            try {
                val mp = MediaPlayer()
                mp.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                mp.setDataSource(ctx, selectedSoundUri(ctx))
                mp.setOnPreparedListener { it.start() }
                mp.setOnCompletionListener { it.release() }
                mp.prepareAsync()
            } catch (_: Exception) {
                try {
                    val fallback = MediaPlayer.create(ctx, R.raw.chime_cash_1)
                    fallback?.setOnCompletionListener { it.release() }
                    fallback?.start()
                } catch (_: Exception) {}
            }

            try {
                @Suppress("DEPRECATION")
                val vib = ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 200, 90, 200), -1))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(250)
                }
            } catch (_: Exception) {}
        }

        fun showOrderNotification(ctx: Context, title: String, body: String) {
            ensureChannel(ctx)
            playChimeDirect(ctx)

            val intent = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pi = PendingIntent.getActivity(ctx, 1001, intent, piFlags)

            val notif = NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSound(selectedSoundUri(ctx))
                .setVibrate(longArrayOf(0, 260, 110, 260))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()

            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify((System.currentTimeMillis() % 100000).toInt(), notif)
        }
    }
}
