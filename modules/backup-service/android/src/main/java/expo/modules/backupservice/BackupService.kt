package expo.modules.backupservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.OptimizedRecord

private const val TAG = "BackupService"
private const val TASK_KEY = "BackupService"
private const val CHANNEL_ID = "backup-progress"
private const val NOTIFICATION_ID = 0x0D53
private const val ACTION_STOP = "expo.modules.backupservice.STOP"

// Without this annotation, Expo reads the record with kotlin-reflect, which fails after R8 optimization.
@OptimizedRecord
class BackupProgress : Record {
  @Field val title: String = ""
  @Field val text: String = ""
  @Field val done: Int = 0
  /** Zero shows a bar without an end. */
  @Field val total: Int = 0
  @Field val canStop: Boolean = true
}

/**
 * Keeps a backup or restore running when the person leaves the app or the screen turns off. The
 * work itself runs in JavaScript. React Native pauses JavaScript timers without a visible screen,
 * except during a headless task, so the service holds one until the JavaScript work ends.
 */
class BackupService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      if (isRunning) onStop?.invoke() else stopSelf()
      return START_NOT_STICKY
    }
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification(this, progress),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
      )
    } catch (error: Exception) {
      // Android refuses this when the app is no longer visible. The work then goes on while it can.
      Log.w(TAG, "Android did not start the service.", error)
      stopSelf()
      return START_NOT_STICKY
    }
    isRunning = true
    super.onStartCommand(intent, flags, startId)
    // After Android ends the process, there is no work left to continue.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?) =
    HeadlessJsTaskConfig(TASK_KEY, Arguments.createMap(), 0, true)

  /** Android 15 limits the service to six hours a day and crashes the app if it does not stop. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    isRunning = false
    super.onDestroy()
  }

  companion object {
    @Volatile private var isRunning = false
    @Volatile private var progress = BackupProgress()

    /** Runs when the person taps Stop in the notification. */
    @Volatile var onStop: (() -> Unit)? = null

    fun start(context: Context, first: BackupProgress) {
      progress = first
      context.startForegroundService(Intent(context, BackupService::class.java))
    }

    fun update(context: Context, next: BackupProgress) {
      progress = next
      if (!isRunning) return
      context.getSystemService(NotificationManager::class.java)
        .notify(NOTIFICATION_ID, notification(context, next))
    }

    private fun notification(context: Context, progress: BackupProgress): Notification {
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(
          CHANNEL_ID,
          "Backup & restore progress",
          NotificationManager.IMPORTANCE_LOW
        )
      )
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
      }
      val builder = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_notify_sync)
        .setContentTitle(progress.title)
        .setContentText(progress.text)
        .setContentIntent(open)
        .setProgress(progress.total, progress.done, progress.total == 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      if (progress.canStop) {
        val stop = Intent(context, BackupService::class.java).setAction(ACTION_STOP)
        builder.addAction(
          0,
          "Stop",
          PendingIntent.getService(context, 0, stop, PendingIntent.FLAG_IMMUTABLE)
        )
      }
      return builder.build()
    }
  }
}
