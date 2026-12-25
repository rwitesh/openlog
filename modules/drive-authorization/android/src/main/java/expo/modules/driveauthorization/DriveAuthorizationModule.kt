package expo.modules.driveauthorization

import android.accounts.Account
import android.accounts.AccountManager
import android.app.Activity
import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.OptimizedRecord

private const val REQUEST_CODE = 0x0D51
private const val CHOOSE_ACCOUNT_REQUEST_CODE = 0x0D52
private const val GOOGLE_ACCOUNT_TYPE = "com.google"

// Without this annotation, Expo reads the record with kotlin-reflect, which fails after R8 optimization.
@OptimizedRecord
class AuthorizeOptions : Record {
  @Field val scopes: List<String> = emptyList()
  @Field val accountEmail: String? = null
  @Field val interactive: Boolean = false
}

/**
 * Gets OAuth access tokens with the Google Identity authorization API. This API asks only for
 * the named scopes, so the app never needs a sign-in or the person's profile.
 */
class DriveAuthorizationModule : Module() {
  private var pendingPromise: Promise? = null
  private var pendingChoice: Promise? = null

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "The React context is not available." }

  override fun definition() = ModuleDefinition {
    Name("DriveAuthorization")

    AsyncFunction("authorizeAsync") { options: AuthorizeOptions, promise: Promise ->
      val builder = AuthorizationRequest.builder().setRequestedScopes(options.scopes.map { Scope(it) })
      options.accountEmail?.let { builder.setAccount(Account(it, GOOGLE_ACCOUNT_TYPE)) }
      Identity.getAuthorizationClient(context)
        .authorize(builder.build())
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            resolveResult(promise, result)
            return@addOnSuccessListener
          }
          val activity = appContext.currentActivity
          if (!options.interactive || activity == null) {
            promise.reject("ERR_AUTH_REQUIRED", "Google needs the person to allow access again.", null)
            return@addOnSuccessListener
          }
          val intent = result.pendingIntent
          if (intent == null) {
            promise.reject("ERR_AUTH_FAILED", "Google did not return an authorization screen.", null)
            return@addOnSuccessListener
          }
          // JS starts one interactive request at a time. A request that is still pending lost its
          // result, for example when Android recreated the activity, so it ends here.
          pendingPromise?.reject("ERR_AUTH_CANCELLED", "A new authorization replaced this one.", null)
          pendingPromise = promise
          try {
            activity.startIntentSenderForResult(intent.intentSender, REQUEST_CODE, null, 0, 0, 0, null)
          } catch (error: Exception) {
            pendingPromise = null
            promise.reject("ERR_AUTH_FAILED", error.message, error)
          }
        }
        .addOnFailureListener { error -> rejectAuthorization(promise, error) }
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

    // Without GET_ACCOUNTS, Android shows an app only the accounts that the person picked for it
    // in the system chooser. OpenLog lists those in its own sheet.
    AsyncFunction("listAccountsAsync") {
      try {
        AccountManager.get(context).getAccountsByType(GOOGLE_ACCOUNT_TYPE).map { it.name }
      } catch (error: SecurityException) {
        emptyList<String>()
      }
    }

    // The system account chooser lists every Google account on the phone without the
    // GET_ACCOUNTS permission. The authorization API alone reuses the account it granted last.
    AsyncFunction("chooseAccountAsync") { selectedEmail: String?, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_AUTH_FAILED", "The app is not in the foreground.", null)
        return@AsyncFunction
      }
      val intent = AccountManager.newChooseAccountIntent(
        selectedEmail?.let { Account(it, GOOGLE_ACCOUNT_TYPE) },
        null,
        arrayOf(GOOGLE_ACCOUNT_TYPE),
        null,
        null,
        null,
        null
      )
      pendingChoice?.reject("ERR_AUTH_CANCELLED", "A new account choice replaced this one.", null)
      pendingChoice = promise
      try {
        activity.startActivityForResult(intent, CHOOSE_ACCOUNT_REQUEST_CODE)
      } catch (error: Exception) {
        pendingChoice = null
        promise.reject("ERR_AUTH_FAILED", error.message, error)
      }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == CHOOSE_ACCOUNT_REQUEST_CODE) {
        val choice = pendingChoice ?: return@OnActivityResult
        pendingChoice = null
        val email = payload.data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)
        if (payload.resultCode != Activity.RESULT_OK || email == null) {
          choice.reject("ERR_AUTH_CANCELLED", "The person closed the account chooser.", null)
        } else {
          choice.resolve(email)
        }
        return@OnActivityResult
      }
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pendingPromise ?: return@OnActivityResult
      pendingPromise = null
      // The result code is not enough: Google also returns "cancelled" when it rejects the app.
      // The status in the intent tells the two apart.
      val data = payload.data
      if (data == null) {
        promise.reject("ERR_AUTH_CANCELLED", "The person closed the Google screen.", null)
        return@OnActivityResult
      }
      try {
        val result = Identity.getAuthorizationClient(context).getAuthorizationResultFromIntent(data)
        resolveResult(promise, result)
      } catch (error: Exception) {
        rejectAuthorization(promise, error)
      }
    }
  }

  /** The message goes to error reports, so it holds only fixed words and never Google's own text. */
  private fun rejectAuthorization(promise: Promise, error: Exception) {
    if (error !is ApiException) {
      promise.reject("ERR_AUTH_FAILED", "Google authorization failed: ${error.javaClass.simpleName}", null)
      return
    }
    if (error.statusCode == CommonStatusCodes.CANCELED) {
      promise.reject("ERR_AUTH_CANCELLED", "The person closed the Google screen.", null)
      return
    }
    val name = CommonStatusCodes.getStatusCodeString(error.statusCode)
    // For example UNREGISTERED_ON_API_CONSOLE, which Google sends with a general status code.
    val reason = Regex("status=([A-Z_]+)").find(error.message.orEmpty())?.groupValues?.get(1)
    val detail = listOfNotNull("${error.statusCode}", name, reason).joinToString(" ")
    promise.reject("ERR_AUTH_FAILED", "Google authorization failed: $detail", null)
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
