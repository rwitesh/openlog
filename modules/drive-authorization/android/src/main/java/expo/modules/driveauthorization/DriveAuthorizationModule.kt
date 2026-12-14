package expo.modules.driveauthorization

import android.accounts.Account
import android.app.Activity
import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST_CODE = 0x0D51
private const val GOOGLE_ACCOUNT_TYPE = "com.google"

/**
 * Gets OAuth access tokens with the Google Identity authorization API. This API asks only for
 * the named scopes, so the app never needs a sign-in or the person's profile.
 */
class DriveAuthorizationModule : Module() {
  private var pendingPromise: Promise? = null

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "The React context is not available." }

  override fun definition() = ModuleDefinition {
    Name("DriveAuthorization")

    AsyncFunction("authorizeAsync") { scopes: List<String>, accountEmail: String?, interactive: Boolean, promise: Promise ->
      val builder = AuthorizationRequest.builder().setRequestedScopes(scopes.map { Scope(it) })
      if (accountEmail != null) builder.setAccount(Account(accountEmail, GOOGLE_ACCOUNT_TYPE))
      Identity.getAuthorizationClient(context)
        .authorize(builder.build())
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            resolveResult(promise, result)
            return@addOnSuccessListener
          }
          val activity = appContext.currentActivity
          if (!interactive || activity == null) {
            promise.reject("ERR_AUTH_REQUIRED", "Google needs the person to allow access again.", null)
            return@addOnSuccessListener
          }
          if (pendingPromise != null) {
            promise.reject("ERR_AUTH_IN_PROGRESS", "An authorization is already in progress.", null)
            return@addOnSuccessListener
          }
          val intent = result.pendingIntent
          if (intent == null) {
            promise.reject("ERR_AUTH_FAILED", "Google did not return an authorization screen.", null)
            return@addOnSuccessListener
          }
          pendingPromise = promise
          try {
            activity.startIntentSenderForResult(intent.intentSender, REQUEST_CODE, null, 0, 0, 0, null)
          } catch (error: Exception) {
            pendingPromise = null
            promise.reject("ERR_AUTH_FAILED", error.message, error)
          }
        }
        .addOnFailureListener { error ->
          promise.reject("ERR_AUTH_FAILED", error.message, error)
        }
    }

    AsyncFunction("clearTokenAsync") { token: String, promise: Promise ->
      Identity.getAuthorizationClient(context)
        .clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { error -> promise.reject("ERR_CLEAR_TOKEN", error.message, error) }
    }

    AsyncFunction("revokeAccessAsync") { scopes: List<String>, accountEmail: String, promise: Promise ->
      val request = RevokeAccessRequest.builder()
        .setAccount(Account(accountEmail, GOOGLE_ACCOUNT_TYPE))
        .setScopes(scopes.map { Scope(it) })
        .build()
      Identity.getAuthorizationClient(context)
        .revokeAccess(request)
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { error -> promise.reject("ERR_REVOKE", error.message, error) }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pendingPromise ?: return@OnActivityResult
      pendingPromise = null
      if (payload.resultCode != Activity.RESULT_OK || payload.data == null) {
        promise.reject("ERR_AUTH_CANCELLED", "The person closed the Google screen.", null)
        return@OnActivityResult
      }
      try {
        val result = Identity.getAuthorizationClient(context).getAuthorizationResultFromIntent(payload.data)
        resolveResult(promise, result)
      } catch (error: Exception) {
        promise.reject("ERR_AUTH_FAILED", error.message, error)
      }
    }
  }

  private fun resolveResult(promise: Promise, result: AuthorizationResult) {
    val token = result.accessToken
    if (token == null) {
      promise.reject("ERR_AUTH_FAILED", "Google did not return an access token.", null)
      return
    }
    promise.resolve(mapOf("accessToken" to token, "grantedScopes" to result.grantedScopes))
  }
}
