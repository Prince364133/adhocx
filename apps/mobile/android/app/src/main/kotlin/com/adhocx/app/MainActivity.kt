package com.adhocx.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import androidx.annotation.NonNull
import androidx.core.view.WindowCompat
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.FlutterEngineCache
import io.flutter.plugin.common.BasicMessageChannel
import io.flutter.plugin.common.JSONMessageCodec
import io.flutter.plugin.common.MethodChannel
import java.lang.reflect.Field
import java.util.Timer
import java.util.TimerTask
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : FlutterFragmentActivity() {
    private val FOREGROUND_CHANNEL = "com.adhocx.app/foreground"
    private val OVERLAY_ENGINE_CACHE_ID = "myCachedEngine"
    private val REQUEST_CHECK_LOCATION_SETTINGS = 4091
    private var pendingGpsResult: MethodChannel.Result? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Modern Android 15+ edge-to-edge compatibility
        WindowCompat.setDecorFitsSystemWindows(window, false)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQUEST_CHECK_LOCATION_SETTINGS) {
            val pending = pendingGpsResult
            pendingGpsResult = null
            pending?.success(resultCode == Activity.RESULT_OK)
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onResume() {
        super.onResume()
        // Also ensure the cached overlay isolate engine has the foreground channel bound
        attachChannelToOverlayEngineIfPresent()
        // Automatically slide down any open overlay bottom sheet when the main app opens/resumes
        notifyOverlayAppOpened()
    }

    private fun notifyOverlayAppOpened() {
        try {
            val overlayEngine = FlutterEngineCache.getInstance().get(OVERLAY_ENGINE_CACHE_ID) ?: return
            BasicMessageChannel(
                overlayEngine.dartExecutor.binaryMessenger,
                "x-slayer/overlay_messenger",
                JSONMessageCodec.INSTANCE
            ).send(mapOf("type" to "APP_OPENED_COLLAPSE_SHEET"))
        } catch (_: Exception) {
            // Overlay engine may not be active
        }
    }

    override fun configureFlutterEngine(@NonNull flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        attachForegroundChannel(flutterEngine)
        attachChannelToOverlayEngineIfPresent()
    }

    private fun attachChannelToOverlayEngineIfPresent() {
        try {
            val overlayEngine = FlutterEngineCache.getInstance().get(OVERLAY_ENGINE_CACHE_ID)
            if (overlayEngine != null) {
                attachForegroundChannel(overlayEngine)
            }
        } catch (_: Exception) {
            // Overlay engine may not be initialized yet
        }
    }

    private fun attachForegroundChannel(flutterEngine: FlutterEngine) {
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, FOREGROUND_CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "bringToFront" -> {
                    try {
                        val intent = Intent(applicationContext, MainActivity::class.java).apply {
                            action = Intent.ACTION_MAIN
                            addCategory(Intent.CATEGORY_LAUNCHER)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        }
                        applicationContext.startActivity(intent)
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("ERROR", e.localizedMessage, null)
                    }
                }
                "closeOverlayService" -> {
                    try {
                        val serviceClass = Class.forName("flutter.overlay.window.flutter_overlay_window.OverlayService")
                        val stopIntent = Intent(applicationContext, serviceClass)
                        applicationContext.stopService(stopIntent)
                        result.success(true)
                    } catch (e: Exception) {
                        result.success(false)
                    }
                }
                "pinOverlayToBottom" -> {
                    val widthDp = call.argument<Int>("widthDp") ?: -1
                    val heightDp = call.argument<Int>("heightDp") ?: 540
                    val enableDrag = call.argument<Boolean>("enableDrag") ?: false
                    Handler(Looper.getMainLooper()).post {
                        result.success(pinOverlayWindow(widthDp, heightDp, enableDrag, isBottomSheet = true, xDp = 0, yDp = 0))
                    }
                }
                "restoreOverlayBall" -> {
                    val widthDp = call.argument<Int>("widthDp") ?: 72
                    val heightDp = call.argument<Int>("heightDp") ?: 72
                    val xDp = call.argument<Int>("xDp") ?: 0
                    val yDp = call.argument<Int>("yDp") ?: 150
                    Handler(Looper.getMainLooper()).post {
                        result.success(pinOverlayWindow(widthDp, heightDp, enableDrag = true, isBottomSheet = false, xDp = xDp, yDp = yDp))
                    }
                }
                "getOverlayWindowPosDp" -> {
                    result.success(getOverlayWindowPositionDp())
                }
                "checkPlayStoreUpdate" -> {
                    try {
                        val appUpdateManager = AppUpdateManagerFactory.create(applicationContext)
                        val infoTask = appUpdateManager.appUpdateInfo
                        infoTask.addOnSuccessListener { info ->
                            val isAvailable =
                                info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
                                info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                            val payload = hashMapOf<String, Any?>(
                                "updateAvailable" to isAvailable,
                                "availableVersionCode" to info.availableVersionCode(),
                                "immediateAllowed" to info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE),
                                "flexibleAllowed" to info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE),
                                "stalenessDays" to info.clientVersionStalenessDays()
                            )
                            result.success(payload)
                        }.addOnFailureListener {
                            result.success(
                                hashMapOf<String, Any?>(
                                    "updateAvailable" to false,
                                    "availableVersionCode" to 0
                                )
                            )
                        }
                    } catch (_: Exception) {
                        result.success(
                            hashMapOf<String, Any?>(
                                "updateAvailable" to false,
                                "availableVersionCode" to 0
                            )
                        )
                    }
                }
                "openPlayStore" -> {
                    try {
                        val marketIntent = Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("market://details?id=$packageName")
                        ).apply {
                            setPackage("com.android.vending")
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        applicationContext.startActivity(marketIntent)
                        result.success(true)
                    } catch (_: Exception) {
                        try {
                            val fallbackIntent = Intent(
                                Intent.ACTION_VIEW,
                                Uri.parse("https://play.google.com/store/apps/details?id=$packageName")
                            ).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            applicationContext.startActivity(fallbackIntent)
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("PLAY_STORE_ERROR", e.localizedMessage, null)
                        }
                    }
                }
                "batteryLevel" -> {
                    // Corporate ETS telemetry / SOS: device battery 0-100 (null when unavailable).
                    try {
                        val bm = applicationContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
                        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                        result.success(if (level in 0..100) level else null)
                    } catch (e: Exception) {
                        result.success(null)
                    }
                }
                "requestEnableGps" -> {
                    try {
                        val locationRequest = LocationRequest.Builder(
                            Priority.PRIORITY_HIGH_ACCURACY,
                            10_000L
                        ).build()
                        val settingsRequest = LocationSettingsRequest.Builder()
                            .addLocationRequest(locationRequest)
                            .setAlwaysShow(true)
                            .build()
                        val settingsClient = LocationServices.getSettingsClient(this)
                        settingsClient.checkLocationSettings(settingsRequest)
                            .addOnSuccessListener {
                                result.success(true)
                            }
                            .addOnFailureListener { exception ->
                                if (exception is ResolvableApiException) {
                                    try {
                                        // Cancel any stale pending callback first
                                        pendingGpsResult?.success(false)
                                        pendingGpsResult = result
                                        exception.startResolutionForResult(
                                            this,
                                            REQUEST_CHECK_LOCATION_SETTINGS
                                        )
                                    } catch (_: IntentSender.SendIntentException) {
                                        pendingGpsResult = null
                                        result.success(false)
                                    }
                                } else {
                                    // Non-GMS fallback: open Android location settings directly
                                    try {
                                        startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                                    } catch (_: Exception) {}
                                    result.success(false)
                                }
                            }
                    } catch (_: Exception) {
                        result.success(false)
                    }
                }
                "canDrawOverlays" -> {
                    val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Settings.canDrawOverlays(applicationContext)
                    } else {
                        true
                    }
                    result.success(granted)
                }
                "openOverlaySettings" -> {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                        result.success(true)
                        return@setMethodCallHandler
                    }
                    try {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:$packageName")
                        )
                        startActivity(intent)
                        result.success(true)
                    } catch (_: Exception) {
                        try {
                            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
                            result.success(true)
                        } catch (_: Exception) {
                            try {
                                val appIntent = Intent(
                                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    Uri.parse("package:$packageName")
                                )
                                startActivity(appIntent)
                                result.success(true)
                            } catch (e: Exception) {
                                result.error("OVERLAY_SETTINGS_ERROR", e.localizedMessage, null)
                            }
                        }
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun getField(clazz: Class<*>, name: String): Field? {
        return try {
            clazz.getDeclaredField(name).apply { isAccessible = true }
        } catch (_: Exception) {
            null
        }
    }

    private fun getDisplayBoundsPx(windowManager: WindowManager): Pair<Int, Int> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = windowManager.currentWindowMetrics.bounds
            Pair(bounds.width(), bounds.height())
        } else {
            val dm = DisplayMetrics()
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay.getRealMetrics(dm)
            Pair(dm.widthPixels, dm.heightPixels)
        }
    }

    private fun pinOverlayWindow(
        widthDp: Int,
        heightDp: Int,
        enableDrag: Boolean,
        isBottomSheet: Boolean,
        xDp: Int,
        yDp: Int
    ): Boolean {
        return try {
            val serviceClass = Class.forName("flutter.overlay.window.flutter_overlay_window.OverlayService")
            val setupClass = Class.forName("flutter.overlay.window.flutter_overlay_window.WindowSetup")
            val instance = getField(serviceClass, "instance")?.get(null) ?: return false

            // Cancel any pending tray snap animation so it cannot pull the sheet back up.
            try {
                (getField(serviceClass, "mTrayTimerTask")?.get(instance) as? TimerTask)?.cancel()
                getField(serviceClass, "mTrayTimerTask")?.set(instance, null)
            } catch (_: Exception) {}
            try {
                (getField(serviceClass, "mTrayAnimationTimer")?.get(instance) as? Timer)?.cancel()
                getField(serviceClass, "mTrayAnimationTimer")?.set(instance, null)
            } catch (_: Exception) {}
            try {
                (getField(serviceClass, "mAnimationHandler")?.get(instance) as? Handler)?.removeCallbacksAndMessages(null)
            } catch (_: Exception) {}

            val windowManager = getField(serviceClass, "windowManager")?.get(instance) as? WindowManager ?: return false
            val flutterView = getField(serviceClass, "flutterView")?.get(instance) as? View ?: return false
            val params = flutterView.layoutParams as? WindowManager.LayoutParams ?: return false

            val density = resources.displayMetrics.density
            val (displayWidthPx, displayHeightPx) = getDisplayBoundsPx(windowManager)

            val targetGravity = if (isBottomSheet) Gravity.BOTTOM else (Gravity.BOTTOM or Gravity.RIGHT)
            try {
                getField(setupClass, "gravity")?.setInt(null, targetGravity)
                getField(setupClass, "enableDrag")?.setBoolean(null, enableDrag)
            } catch (_: Exception) {}

            params.gravity = targetGravity
            params.flags = (params.flags and WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS.inv()) or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_INSET_DECOR or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED

            if (isBottomSheet) {
                val targetHeightPx = min((heightDp * density).roundToInt().coerceAtLeast(1), displayHeightPx)
                params.width = if (widthDp <= 0) WindowManager.LayoutParams.MATCH_PARENT else (widthDp * density).roundToInt()
                params.height = targetHeightPx
                params.x = 0
                params.y = 0
                try {
                    getField(serviceClass, "lastYPosition")?.setInt(instance, 0)
                } catch (_: Exception) {}
            } else {
                val ballWidthPx = (widthDp * density).roundToInt().coerceAtLeast(1)
                val ballHeightPx = (heightDp * density).roundToInt().coerceAtLeast(1)
                val maxX = (displayWidthPx - ballWidthPx).coerceAtLeast(0)
                val maxY = (displayHeightPx - ballHeightPx).coerceAtLeast(0)
                val targetX = (xDp * density).roundToInt().coerceIn(0, maxX)
                val targetY = (yDp * density).roundToInt().coerceIn(0, maxY)
                params.width = ballWidthPx
                params.height = ballHeightPx
                params.x = targetX
                params.y = targetY
                try {
                    getField(serviceClass, "lastYPosition")?.setInt(instance, targetY)
                } catch (_: Exception) {}
            }

            windowManager.updateViewLayout(flutterView, params)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun getOverlayWindowPositionDp(): Map<String, Int>? {
        return try {
            val serviceClass = Class.forName("flutter.overlay.window.flutter_overlay_window.OverlayService")
            val instance = getField(serviceClass, "instance")?.get(null) ?: return null
            val flutterView = getField(serviceClass, "flutterView")?.get(instance) as? View ?: return null
            val params = flutterView.layoutParams as? WindowManager.LayoutParams ?: return null
            val density = resources.displayMetrics.density
            if (density <= 0f) return null
            mapOf(
                "x" to (params.x / density).roundToInt(),
                "y" to (params.y / density).roundToInt()
            )
        } catch (_: Exception) {
            null
        }
    }
}
