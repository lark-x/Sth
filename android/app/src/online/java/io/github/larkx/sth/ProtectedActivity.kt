package io.github.larkx.sth

import androidx.activity.ComponentActivity

// The online APK does not include the share target, device lock or notification code.
abstract class ProtectedActivity : ComponentActivity() {
    val unlocked = true
    protected open fun onUnlocked() {}
}

@Suppress("UNUSED_PARAMETER")
fun mobileFeatures(activity: MainActivity, links: WorkspaceLinks): MobileFeatures? = null
