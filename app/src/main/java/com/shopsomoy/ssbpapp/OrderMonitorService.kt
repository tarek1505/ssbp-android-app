package com.shopsomoy.ssbpapp

import android.content.Context

/**
 * Legacy foreground service removed in v8.0 to eliminate battery drain warnings
 * and persistent "রিয়েল-টাইম অর্ডার অ্যালার্ট সক্রিয় আছে" status-bar spam.
 * Instant <1s push now runs via Google Play Services (SsbpFirebaseMessagingService).
 */
object OrderMonitorService {
    const val MONITOR_CHANNEL_ID = "ssbp_live_monitor_silent"
    fun start(@Suppress("UNUSED_PARAMETER") ctx: Context) {}
    fun stop(@Suppress("UNUSED_PARAMETER") ctx: Context) {}
}
