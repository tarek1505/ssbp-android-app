package com.shopsomoy.ssbpapp

import android.content.Context
import android.os.Build
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * True WooCommerce-Grade Firebase Cloud Messaging Receiver (v8.5):
 * - 0% background battery drain (uses Google Play Services shared socket)
 * - ZERO persistent foreground service notification
 * - <1 second delivery for BOTH SS Business Pro Orders AND SS AI Chat Live Alerts!
 * - Plays user's exact selected Cash Sound or Loud Chat Alarm immediately
 */
class SsbpFirebaseMessagingService : FirebaseMessagingService() {

    override fun onCreate() {
        super.onCreate()
        OrderPollWorker.ensureChannel(applicationContext)
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString("fcm_token", token).apply()
        uploadTokenToStore(applicationContext, token)
        uploadTokenToChatStore(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val d = message.data
        if (d.isEmpty()) return

        val prefs = getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
        val ev = d["event"] ?: "new_order"

        if (ev == "chat_human" || ev == "chat_message") {
            val isHuman = (ev == "chat_human") || (d["urgent"] == "1")
            if (isHuman && !prefs.getBoolean("chat_alert_live_help", true)) return
            if (!isHuman && !prefs.getBoolean("chat_alert_new_msg", true)) return
            val urgentRepeat = isHuman && prefs.getBoolean("chat_alert_urgent_repeat", true)
            val title = d["title"] ?: if (isHuman) "🆘 লাইভ সাপোর্ট চান" else "💬 নতুন চ্যাট মেসেজ"
            val body = d["body"] ?: "কাস্টমার একটি নতুন মেসেজ পাঠিয়েছেন"
            val sid = d["session_id"]?.toIntOrNull() ?: 0
            OrderPollWorker.showOrderNotification(applicationContext, title, body, "chat", urgentRepeat)
            MainActivity.notifyChatPushArrived(sid)
            return
        }

        if (ev == "site_error") {
            if (!prefs.getBoolean("alert_site_down", true)) return
            val title = d["title"] ?: "🚨 সাইটে ক্রিটিক্যাল এরর!"
            val body = d["body"] ?: "আপনার ওয়েবসাইটে ত্রুটি ধরা পড়েছে — দ্রুত চেক করুন।"
            OrderPollWorker.showOrderNotification(applicationContext, title, body, "order")
            return
        }

        if (ev == "new_order") {
            val oid = d["id"]?.toIntOrNull() ?: 0
            val lastOid = prefs.getInt("last_order_id", 0)
            if (oid > 0 && oid <= lastOid) return
            if (oid > lastOid) {
                prefs.edit().putInt("last_order_id", oid).putLong("last_poll_ms", System.currentTimeMillis()).apply()
            }
            if (!prefs.getBoolean("alert_new_order", true)) return
            val title = d["title"] ?: "🎉 নতুন অর্ডার #$oid"
            val body = d["body"] ?: "${d["customer"] ?: "কাস্টমার"} — ৳${d["total"] ?: "0"}"
            OrderPollWorker.showOrderNotification(applicationContext, title, body, d["sound"] ?: "order")
        } else if (ev == "courier") {
            if (!prefs.getBoolean("alert_courier", false)) return
            val title = d["title"] ?: "🚚 কুরিয়ার আপডেট"
            val body = d["body"] ?: ""
            OrderPollWorker.showOrderNotification(applicationContext, title, body, "courier")
        }
    }

    companion object {
        fun uploadTokenToStore(ctx: Context, token: String) {
            if (token.length < 20) return
            val prefs = ctx.getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val siteUrl = prefs.getString("site_url", "") ?: ""
            val authTok = prefs.getString("token", "") ?: ""
            if (siteUrl.isEmpty() || authTok.isEmpty()) return

            Thread {
                try {
                    val url = URL("$siteUrl/wp-json/ssbp-app/v1/device/fcm")
                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 8000
                        readTimeout = 8000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("X-SSBP-Token", authTok)
                        setRequestProperty("Authorization", "Bearer $authTok")
                    }
                    val body = JSONObject().apply {
                        put("fcm_token", token)
                        put("device", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                    }.toString()
                    conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    val code = conn.responseCode
                    if (code == 200) {
                        prefs.edit().putBoolean("fcm_synced", true).apply()
                    }
                    conn.disconnect()
                } catch (_: Exception) {}
            }.start()
        }

        fun uploadTokenToChatStore(ctx: Context, token: String) {
            if (token.length < 20) return
            val prefs = ctx.getSharedPreferences(OrderPollWorker.PREFS_NAME, Context.MODE_PRIVATE)
            val chatSite = (prefs.getString("chat_push_site", "") ?: "").trimEnd('/')
            val chatKey = prefs.getString("chat_push_key", "") ?: ""
            if (chatSite.isEmpty() || chatKey.isEmpty()) return

            Thread {
                try {
                    val url = URL("$chatSite/wp-json/ssac/v1/app/register-push?_t=${System.currentTimeMillis()}")
                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 8000
                        readTimeout = 8000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("X-SSAC-App-Key", chatKey)
                        setRequestProperty("Authorization", "Bearer $chatKey")
                    }
                    val body = JSONObject().apply {
                        put("fcm_token", token)
                        put("device", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                    }.toString()
                    conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    val code = conn.responseCode
                    if (code == 200) {
                        prefs.edit().putBoolean("chat_fcm_synced", true).apply()
                    }
                    conn.disconnect()
                } catch (_: Exception) {}
            }.start()
        }
    }
}
