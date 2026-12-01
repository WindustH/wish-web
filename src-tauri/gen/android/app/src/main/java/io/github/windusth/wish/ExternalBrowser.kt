package io.github.windusth.wish

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.WebView
import androidx.core.graphics.ColorUtils
import androidx.webkit.WebViewCompat
import org.json.JSONObject

/**
 * Opens OAuth sign-in pages in a Custom Tab inside Wish's task stack so Android OEM power
 * managers keep Wish's loopback callback relay and SSH tunnel responsive while authenticating.
 */
internal class ExternalBrowser(private val activity: MainActivity) {
  private val hexColor = Regex("#[0-9a-fA-F]{6}")

  fun install(webView: WebView) {
    WebViewCompat.addWebMessageListener(
      webView, "wishExternalBrowser", setOf("http://tauri.localhost", "https://tauri.localhost")
    ) { _, message, _, mainFrame, reply ->
      if (!mainFrame) return@addWebMessageListener
      val input = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
      val id = input.optString("id")
      when (input.optString("action")) {
        "open" -> open(id, input.optString("url"), input.optString("color"), reply::postMessage)
        "return" -> returnToApp(id, reply::postMessage)
      }
    }
  }

  private fun open(id: String, address: String, colorHex: String, respond: (String) -> Unit) {
    val uri = runCatching { Uri.parse(address) }.getOrNull()
    val scheme = uri?.scheme?.lowercase()
    if (uri == null || (scheme != "http" && scheme != "https") || uri.host.isNullOrBlank()) {
      respond(JSONObject().put("id", id).put("error", "Expected an HTTP or HTTPS link").toString())
      return
    }
    val customTab = Intent(Intent.ACTION_VIEW, uri).apply {
      putExtras(Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) })
      putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
      putExtra("android.support.customtabs.extra.SHARE_MENU_ITEM", false)
      putExtra("androidx.browser.customtabs.extra.SHARE_STATE", 2)
      if (hexColor.matches(colorHex)) {
        val color = Color.parseColor(colorHex)
        putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", color)
        val light = ColorUtils.calculateLuminance(color) > 0.5
        putExtra("androidx.browser.customtabs.extra.COLOR_SCHEME", if (light) 1 else 2)
      }
    }
    activity.runOnUiThread {
      val started = runCatching { activity.startActivity(customTab) }
        .recoverCatching { activity.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
      val payload = JSONObject().put("id", id)
      started.fold(
        onSuccess = { payload.put("ok", true) },
        onFailure = { payload.put("error", it.message ?: "Could not open browser") },
      )
      respond(payload.toString())
    }
  }

  private fun returnToApp(id: String, respond: (String) -> Unit) {
    activity.runOnUiThread {
      val intent = Intent(activity, MainActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      val ok = runCatching { activity.startActivity(intent) }.isSuccess
      respond(JSONObject().put("id", id).put("ok", ok).toString())
    }
  }
}
