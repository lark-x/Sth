package io.github.larkx.sth

import android.app.KeyguardManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Bundle
import android.os.CancellationSignal
import android.view.View
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity

/** Locked builds keep both the editor and capture activity hidden until local authentication. */
abstract class ProtectedActivity : ComponentActivity() {
    var unlocked = !BuildConfig.LOCK
        private set
    private var prompt: CancellationSignal? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (BuildConfig.LOCK) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            findViewById<View>(android.R.id.content).visibility = View.INVISIBLE
        }
    }

    @Suppress("DEPRECATION")
    override fun onResume() {
        super.onResume()
        if (unlocked || prompt != null) return
        if (!getSystemService(KeyguardManager::class.java).isDeviceSecure) {
            Toast.makeText(this, "请先设置系统锁屏密码。", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        val signal = CancellationSignal()
        prompt = signal
        BiometricPrompt.Builder(this).setTitle("解锁 Sth").setDeviceCredentialAllowed(true)
            .build().authenticate(signal, mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    if (prompt !== signal || isFinishing) return
                    prompt = null
                    unlocked = true
                    findViewById<View>(android.R.id.content).visibility = View.VISIBLE
                    onUnlocked()
                }
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    if (prompt === signal) finish()
                }
            })
    }

    protected open fun onUnlocked() {}

    override fun onStop() {
        if (BuildConfig.LOCK) {
            unlocked = false
            findViewById<View>(android.R.id.content).visibility = View.INVISIBLE
        }
        super.onStop()
    }

    override fun onDestroy() {
        val signal = prompt
        prompt = null
        signal?.cancel()
        super.onDestroy()
    }
}
