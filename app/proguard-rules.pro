# SS Business Pro Android App ProGuard rules
-keepclassmembers class com.shopsomoy.ssbpapp.MainActivity$NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.shopsomoy.ssbpapp.SsbpFirebaseMessagingService { *; }
