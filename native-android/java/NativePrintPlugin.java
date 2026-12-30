package __PACKAGE__;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativePrint")
public class NativePrintPlugin extends Plugin {

    // Keeps the off-screen WebView alive while Android renders the print job.
    private WebView printView;

    private void startJob(WebView view) {
        PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        manager.print("AlMakhzan", view.createPrintDocumentAdapter("AlMakhzan"),
                new PrintAttributes.Builder().build());
    }

    @PluginMethod
    public void print(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                startJob(getBridge().getWebView());
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html", "");
        getActivity().runOnUiThread(() -> {
            try {
                printView = new WebView(getActivity());
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        startJob(view);
                        call.resolve();
                    }
                });
                printView.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }
}
