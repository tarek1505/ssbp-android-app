package com.shopsomoy.ssbpapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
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
        return if (pollOnce(applicationContext)) Result.success() else Result.retry()
    }

    companion object {
        const val PREFS_NAME = "ssbp_app_prefs_v3"
        const val CHANNEL_ID = "ssbp_alerts_v6_realtime"
        const val CHAT_CHANNEL_ID = "ssbp_chat_alerts_v1_loud"
        private val notifIdSeq = java.util.concurrent.atomic.AtomicInteger(3000)

        @Volatile
        private var activePlayer: MediaPlayer? = null

        fun pollOnce(ctx: Context): Boolean {
            val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val siteUrl = prefs.getString("site_url", "") ?: ""
            val token   = prefs.getString("token", "") ?: ""
            if (siteUrl.isEmpty() || token.isEmpty()) return true

            val onOrder   = prefs.getBoolean("alert_new_order", true)
            val onInc     = prefs.getBoolean("alert_incomplete", false)
            val onCourier = prefs.getBoolean("alert_courier", false)
            var lastOid   = prefs.getInt("last_order_id", 0)
            val lastIncId = prefs.getInt("last_inc_id", 0)

            try {
                val url = URL("$siteUrl/wp-json/ssbp-app/v1/alerts/poll?_t=${System.currentTimeMillis()}")
                val conn = url.openConnection() as HttpURLConnection
                conn.requestMethod = "GET"
                conn.connectTimeout = 10000
                conn.readTimeout = 10000
                conn.useCaches = false
                conn.setRequestProperty("Cache-Control", "no-cache")
                conn.setRequestProperty("X-SSBP-Token", token)
                conn.setRequestProperty("Authorization", "Bearer $token")

                val respCode = conn.responseCode
                if (respCode == 200) {
                    prefs.edit().putInt("site_fail_streak", 0).apply()
                    val json = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                    prefs.edit().putLong("last_poll_ms", System.currentTimeMillis()).apply()

                    val rec = json.optJSONArray("recent_orders")
                    val lo  = json.optJSONObject("latest_order")
                    var maxSeen = lastOid

                    if (rec != null && rec.length() > 0) {
                        val newestId = rec.getJSONObject(0).optInt("id", 0)
                        if (lastOid == 0 && newestId > 0) {
                            prefs.edit().putInt("last_order_id", newestId).apply()
                            lastOid = newestId
                            maxSeen = newestId
                        } else if (onOrder && lastOid > 0) {
                            for (i in rec.length() - 1 downTo 0) {
                                val item = rec.getJSONObject(i)
                                val oid = item.optInt("id", 0)
                                if (oid > lastOid) {
                                    showOrderNotification(
                                        ctx,
                                        "🎉 নতুন অর্ডার #$oid",
                                        "${item.optString("customer", "কাস্টমার")} — ৳${item.optInt("total", 0)}",
                                        "order"
                                    )
                                    if (oid > maxSeen) maxSeen = oid
                                }
                            }
                            if (maxSeen > lastOid) prefs.edit().putInt("last_order_id", maxSeen).apply()
                        }
                    } else if (lo != null) {
                        val oid = lo.optInt("id", 0)
                        if (onOrder && lastOid > 0 && oid > lastOid) {
                            showOrderNotification(
                                ctx,
                                "🎉 নতুন অর্ডার #$oid",
                                "${lo.optString("customer", "কাস্টমার")} — ৳${lo.optInt("total", 0)}",
                                "order"
                            )
                        }
                        if (oid > maxSeen) prefs.edit().putInt("last_order_id", oid).apply()
                    }
                    val li = json.optJSONObject("latest_incomplete")
                    if (li != null) {
                        val iid = li.optInt("id", 0)
                        if (onInc && lastIncId > 0 && iid > lastIncId) {
                            showOrderNotification(
                                ctx,
                                "💬 নতুন অসম্পূর্ণ অর্ডার #$iid",
                                "${li.optString("customer", "কাস্টমার")} (${li.optString("phone", "")})",
                                "order"
                            )
                        }
                        if (iid > 0 && iid != lastIncId) prefs.edit().putInt("last_inc_id", iid).apply()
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
                                        ctx,
                                        "🚚 কুরিয়ার আপডেট #${first.optInt("id")}",
                                        "${first.optString("customer")} — ${first.optString("status")}",
                                        "courier"
                                    )
                                }
                                prefs.edit().putString("seen_courier_keys", "$seen|$key".takeLast(400)).apply()
                            }
                        }
                    }
                } else if (respCode >= 500) {
                    val streak = prefs.getInt("site_fail_streak", 0) + 1
                    prefs.edit().putInt("site_fail_streak", streak).apply()
                    if (streak == 2 && prefs.getBoolean("alert_site_down", true)) {
                        showOrderNotification(ctx, "🚨 সাইট ডাউন / সার্ভার এরর ($respCode)", "আপনার ওয়েবসাইটে সার্ভার সমস্যা দেখা দিয়েছে — দ্রুত চেক করুন।", "order")
                    }
                }
                conn.disconnect()
                return true
            } catch (_: Exception) {
                val streak = prefs.getInt("site_fail_streak", 0) + 1
                prefs.edit().putInt("site_fail_streak", streak).apply()
                if (streak == 3 && prefs.getBoolean("alert_site_down", true)) {
                    showOrderNotification(ctx, "🚨 সাইটে সংযোগ পাওয়া যাচ্ছে না", "আপনার ওয়েবসাইট অফলাইন বা হোস্টিংয়ে সমস্যা হতে পারে।", "order")
                }
                return false
            }
        }

        fun selectedSoundUri(ctx: Context, eventType: String = "order"): Uri {
            val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val defMode = when (eventType) {
                "courier" -> "chime_3"
                "chat"    -> "chat_loud"
                else      -> "chime_2"
            }
            val mode = prefs.getString("sound_mode_$eventType", prefs.getString("sound_mode", defMode)) ?: defMode
            if (mode == "custom") {
                val uriStr = prefs.getString("custom_sound_uri_$eventType", prefs.getString("custom_sound_uri", "")) ?: ""
                if (uriStr.isNotEmpty()) return Uri.parse(uriStr)
            }
            val resId = when (mode) {
                "chime_1"   -> R.raw.chime_cash_1
                "chime_3"   -> R.raw.chime_cash_3
                "chat_loud" -> R.raw.chime_chat_alert
                else        -> R.raw.chime_cash_2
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
                    val defaultUri = Uri.parse("android.resource://${ctx.packageName}/${R.raw.chime_cash_2}")
                    val ch = NotificationChannel(CHANNEL_ID, "SS Business Pro রিয়েল-টাইম অ্যালার্ট", NotificationManager.IMPORTANCE_HIGH).apply {
                        description = "নতুন অর্ডার ও কুরিয়ার নোটিফিকেশন (ক্যাশ সাউন্ডসহ)"
                        enableVibration(true)
                        vibrationPattern = longArrayOf(0, 260, 110, 260)
                        setSound(defaultUri, attrs)
                    }
                    nm.createNotificationChannel(ch)
                }
                if (nm.getNotificationChannel(CHAT_CHANNEL_ID) == null) {
                    val chatAttrs = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    val chatUri = Uri.parse("android.resource://${ctx.packageName}/${R.raw.chime_chat_alert}")
                    val chChat = NotificationChannel(CHAT_CHANNEL_ID, "SS AI Chat মেসেজ ও লাইভ সাপোর্ট অ্যালার্ট", NotificationManager.IMPORTANCE_HIGH).apply {
                        description = "কাস্টমারের নতুন মেসেজ ও লাইভ সাপোর্ট রিকোয়েস্টের লাউড অ্যালার্ম"
                        enableVibration(true)
                        vibrationPattern = longArrayOf(0, 320, 120, 320, 120, 360)
                        setSound(chatUri, chatAttrs)
                    }
                    nm.createNotificationChannel(chChat)
                }
            }
        }

        /**
         * 100% Reliable Synchronous Audio Playback:
         * Keeps strong reference in activePlayer so GC can NEVER kill playback mid-chime.
         * Supports loud alarm mode (plays twice for urgent "needs human" live chat requests).
         */
        fun playChimeDirect(ctx: Context, eventType: String = "order", repeatCount: Int = 1) {
            val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val defMode = when (eventType) {
                "courier" -> "chime_3"
                "chat"    -> "chat_loud"
                else      -> "chime_2"
            }
            val mode = prefs.getString("sound_mode_$eventType", prefs.getString("sound_mode", defMode)) ?: defMode
            if (mode == "silent") return

            try {
                activePlayer?.let {
                    try { if (it.isPlaying) it.stop() } catch (_: Exception) {}
                    try { it.release() } catch (_: Exception) {}
                }
                activePlayer = null

                if (mode == "custom") {
                    val uriStr = prefs.getString("custom_sound_uri_$eventType", prefs.getString("custom_sound_uri", "")) ?: ""
                    if (uriStr.isNotEmpty()) {
                        val rt = RingtoneManager.getRingtone(ctx.applicationContext, Uri.parse(uriStr))
                        if (rt != null) {
                            rt.play()
                            vibratePhone(ctx, repeatCount > 1)
                            return
                        }
                    }
                }

                val resId = when (mode) {
                    "chime_1"   -> R.raw.chime_cash_1
                    "chime_3"   -> R.raw.chime_cash_3
                    "chat_loud" -> R.raw.chime_chat_alert
                    else        -> R.raw.chime_cash_2
                }
                val mp = MediaPlayer.create(ctx.applicationContext, resId)
                if (mp != null) {
                    activePlayer = mp
                    var played = 1
                    mp.setVolume(1.0f, 1.0f)
                    mp.setOnCompletionListener {
                        if (played < repeatCount) {
                            played++
                            try { it.seekTo(0); it.start() } catch (_: Exception) {
                                try { it.release() } catch (_: Exception) {}
                                if (activePlayer === it) activePlayer = null
                            }
                        } else {
                            try { it.release() } catch (_: Exception) {}
                            if (activePlayer === it) activePlayer = null
                        }
                    }
                    mp.start()
                }
            } catch (_: Exception) {}

            vibratePhone(ctx, repeatCount > 1)
        }

        private fun vibratePhone(ctx: Context, urgent: Boolean = false) {
            try {
                @Suppress("DEPRECATION")
                val vib = ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                val pattern = if (urgent) longArrayOf(0, 340, 120, 340, 120, 380) else longArrayOf(0, 220, 90, 220)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createWaveform(pattern, -1))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(if (urgent) 450 else 280)
                }
            } catch (_: Exception) {}
        }

        fun showOrderNotification(ctx: Context, title: String, body: String, eventType: String = "order", urgentRepeat: Boolean = false) {
            ensureChannel(ctx)
            val isChat = eventType == "chat"
            val chId = if (isChat) CHAT_CHANNEL_ID else CHANNEL_ID
            playChimeDirect(ctx, eventType, if (urgentRepeat) 2 else 1)

            val intent = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                if (isChat) putExtra("open_tab", "chat")
            }
            val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val reqCode = if (isChat) 1002 else 1001
            val pi = PendingIntent.getActivity(ctx, reqCode, intent, piFlags)

            val notif = NotificationCompat.Builder(ctx, chId)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(if (urgentRepeat) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_MESSAGE)
                .setSound(selectedSoundUri(ctx, eventType))
                .setVibrate(if (urgentRepeat) longArrayOf(0, 340, 120, 340, 120, 380) else longArrayOf(0, 260, 110, 260))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()

            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(notifIdSeq.incrementAndGet(), notif)
        }
    }
}
