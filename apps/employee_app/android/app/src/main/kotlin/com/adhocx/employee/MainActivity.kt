package com.adhocx.employee

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.annotation.NonNull
import androidx.core.view.WindowCompat
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterFragmentActivity() {
    private val EMPLOYEE_CHANNEL = "com.adhocx.employee/app"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannels()
        // Modern Android edge-to-edge system bar compatibility
        WindowCompat.setDecorFitsSystemWindows(window, false)
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val notificationManager =
            getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val operationalChannel = NotificationChannel(
            "adhocx_operational_alerts",
            "Trip and operational alerts",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Trip status and driver arrival alerts"
            enableVibration(true)
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                audioAttributes,
            )
        }
        val urgentDispatchChannel = NotificationChannel(
            "adhocx_trip_dispatch_urgent",
            "Urgent dispatch alerts",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Urgent trip dispatch alerts"
            enableVibration(true)
            setSound(
                Uri.parse("android.resource://$packageName/${R.raw.dispatch_alert}"),
                audioAttributes,
            )
        }

        notificationManager.createNotificationChannel(operationalChannel)
        notificationManager.createNotificationChannel(urgentDispatchChannel)
    }

    override fun configureFlutterEngine(@NonNull flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, EMPLOYEE_CHANNEL).setMethodCallHandler { call, result ->
            if (call.method == "bringToFront") {
                try {
                    val intent = Intent(applicationContext, MainActivity::class.java).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                        addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    applicationContext.startActivity(intent)
                    result.success(true)
                } catch (e: Exception) {
                    result.error("ERROR", e.localizedMessage, null)
                }
            } else {
                result.notImplemented()
            }
        }
    }
}

