package tr.okulservisi.takip;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BatteryOptimizationPlugin.class); // super.onCreate'ten ÖNCE
        super.onCreate(savedInstanceState);
        // Çocuk fotoğraflarının kopyalanmaması: ekran görüntüsü / ekran kaydı engellenir, son uygulamalar önizlemesi boş görünür.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }
}
