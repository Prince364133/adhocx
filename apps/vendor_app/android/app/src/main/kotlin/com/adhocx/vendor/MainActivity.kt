package com.adhocx.vendor

import android.app.Activity
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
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
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterFragmentActivity() {
    private val VENDOR_CHANNEL = "com.adhocx.vendor/foreground"
    private val REQUEST_CHECK_LOCATION_SETTINGS = 4091
    private var pendingGpsResult: MethodChannel.Result? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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

    override fun configureFlutterEngine(@NonNull flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, VENDOR_CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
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
                else -> result.notImplemented()
            }
        }
    }
}
