package io.github.windusth.wish

import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : TauriActivity() {
  private var hostWebView: WebView? = null
  private var browser: DeviceBrowser? = null
  private val packageDownloads = PackageDownloads(this)

  override fun onDestroy() {
    hostWebView = null
    browser?.close()
    super.onDestroy()
  }

  override fun onPause() {
    pendingKeyboard = false
    hostWebView?.evaluateJavascript("window.dispatchEvent(new Event('wish:android-pause'))", null)
    super.onPause()
  }

  // Only a fresh launcher intent, not returning from the camera or a file picker.
  private var launcherReturn = false
  private var pendingKeyboard = false

  private fun showComposerKeyboard(view: WebView) {
    if (view !== hostWebView) return
    pendingKeyboard = !view.hasWindowFocus()
    if (pendingKeyboard) return
    // A DOM focus on cold launch may leave the DecorView serving the IME.
    // Give the host WebView native focus, then let it create the input connection.
    view.isFocusableInTouchMode = true
    if (!view.requestFocus()) return
    view.postOnAnimation {
      if (view !== hostWebView || !view.hasWindowFocus() || !view.hasFocus()) return@postOnAnimation
      val input = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
      if (!input.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)) {
        WindowCompat.getInsetsController(window, view).show(WindowInsetsCompat.Type.ime())
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    launcherReturn = intent.action == Intent.ACTION_MAIN && intent.hasCategory(Intent.CATEGORY_LAUNCHER)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus && pendingKeyboard) hostWebView?.let { showComposerKeyboard(it) }
    if (hasFocus && launcherReturn) {
      launcherReturn = false
      hostWebView?.evaluateJavascript("window.dispatchEvent(new Event('wish:android-launch'))", null)
    }
  }

  override fun onResume() {
    super.onResume()
    hostWebView?.evaluateJavascript("window.dispatchEvent(new Event('wish:android-resume'))", null)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    val transparent = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
    enableEdgeToEdge(statusBarStyle = transparent, navigationBarStyle = transparent)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
    super.onCreate(savedInstanceState)

    val content = findViewById<View>(android.R.id.content)
    val handled = WindowInsetsCompat.Type.systemBars() or
      WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, windowInsets ->
      val safe = windowInsets.getInsets(handled)
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      // The WebView now occupies the safe rectangle, including when the keyboard is open.
      WindowInsetsCompat.Builder(windowInsets)
        .setDisplayCutout(null)
        .setInsets(handled, Insets.NONE)
        .build()
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    hostWebView = webView
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
    WebViewCompat.addWebMessageListener(
      webView, "wishKeyboard", setOf("http://tauri.localhost", "https://tauri.localhost")
    ) { view, message, _, mainFrame, _ ->
      if (!mainFrame || message.data != "show") return@addWebMessageListener
      showComposerKeyboard(view)
    }
    packageDownloads.install(webView)
    ExternalBrowser(this).install(webView)
    browser = DeviceBrowser(this, webView).also { it.install(); it.resetOnHostReload() }
    val content = findViewById<View>(android.R.id.content)
    val navigation = Paint()
    val surface = object : ColorDrawable() {
      override fun draw(canvas: Canvas) {
        super.draw(canvas)
        val bottom = bounds.bottom.toFloat()
        canvas.drawRect(0f, bottom - content.paddingBottom, bounds.right.toFloat(), bottom, navigation)
      }
    }
    val colors = Regex("#[0-9a-fA-F]{6},#[0-9a-fA-F]{6}")
    WebViewCompat.addWebMessageListener(
      webView, "wishSystemBars", setOf("http://tauri.localhost", "https://tauri.localhost")
    ) { _, message, _, mainFrame, _ ->
      if (!mainFrame) return@addWebMessageListener
      val messageColors = message.data ?: return@addWebMessageListener
      if (!colors.matches(messageColors)) return@addWebMessageListener
      val top = Color.parseColor(messageColors.substringBefore(','))
      val bottom = Color.parseColor(messageColors.substringAfter(','))
      surface.color = top
      navigation.color = bottom
      if (content.background !== surface) content.background = surface
      content.invalidate()
      val bars = WindowCompat.getInsetsController(window, window.decorView)
      bars.isAppearanceLightStatusBars = ColorUtils.calculateLuminance(top) > 0.5
      bars.isAppearanceLightNavigationBars = ColorUtils.calculateLuminance(bottom) > 0.5
    }
  }
}
