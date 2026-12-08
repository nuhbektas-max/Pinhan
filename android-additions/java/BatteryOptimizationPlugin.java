package tr.okulservisi.takip;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Pil optimizasyonu muafiyeti: isIgnoring() / request(); sefer boyunca CPU'yu uyanık tutma: keepAwake() / release(). JS: Capacitor.registerPlugin('BatteryOptimization') */
@CapacitorPlugin(name = "BatteryOptimization")
public class BatteryOptimizationPlugin extends Plugin {
    private PowerManager.WakeLock wakeLock;

    /** Ekran kapalıyken de konum gönderimi (ağ isteği) için CPU uyumasın; en çok 14 saat, sefer bitince release(). */
    @PluginMethod
    public synchronized void keepAwake(PluginCall call) {
        try {
            if (wakeLock == null || !wakeLock.isHeld()) {
                PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "okulservisi:sefer");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(14 * 60 * 60 * 1000L);
            }
        } catch (Exception e) { /* izin/OEM kısıtı: sessizce geç */ }
        call.resolve();
    }

    /** Sinyal kesildi alarmı: ALARM kanalında yüksek sesli uyarı tonu + titreşim (ekran kapalıyken de çalar). */
    @PluginMethod
    public void alarm(PluginCall call) {
        try {
            final ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_ALARM, 100);
            tg.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, 1800);
            new Handler(Looper.getMainLooper()).postDelayed(tg::release, 2200);
            Vibrator v = (Vibrator) getContext().getSystemService(android.content.Context.VIBRATOR_SERVICE);
            if (v != null) {
                long[] pat = {0, 500, 200, 500, 200, 500};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) v.vibrate(VibrationEffect.createWaveform(pat, -1)); else v.vibrate(pat, -1);
            }
        } catch (Exception e) { /* ses/titreşim yok */ }
        call.resolve();
    }

    @PluginMethod
    public synchronized void release(PluginCall call) {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception e) { /* */ }
        wakeLock = null;
        call.resolve();
    }

    @PluginMethod
    public void isIgnoring(PluginCall call) {
        boolean ignoring = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
            ignoring = pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        JSObject ret = new JSObject();
        ret.put("value", ignoring);
        call.resolve(ret);
    }

    @PluginMethod
    public void request(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            // Yedek: genel pil ayarları listesi
            Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }
}
