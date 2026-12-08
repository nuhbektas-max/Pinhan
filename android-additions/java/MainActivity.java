package tr.okulservisi.takip;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BatteryOptimizationPlugin.class); // super.onCreate'ten ÖNCE
        super.onCreate(savedInstanceState);
    }
}
