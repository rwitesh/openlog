package expo.modules.backupservice

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BackupServiceModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "The React context is not available." }

  override fun definition() = ModuleDefinition {
    Name("BackupService")

    Events("onStop")

    OnCreate {
      BackupService.onStop = { sendEvent("onStop") }
    }

    OnDestroy {
      BackupService.onStop = null
    }

    Function("start") { progress: BackupProgress ->
      BackupService.start(context, progress)
    }

    Function("update") { progress: BackupProgress ->
      BackupService.update(context, progress)
    }
  }
}
