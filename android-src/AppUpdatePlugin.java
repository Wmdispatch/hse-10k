package com.wmdispatch.hse10k.offline;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/**
 * Updates the screens and questions of the app without a new APK.
 *
 * The APK always holds a complete copy. A newer copy is downloaded from the website into the app's
 * private storage, checked, and used the next time the app opens. A new copy is on trial until the
 * page calls ready(). If that does not happen, the app goes back to the copy that worked before.
 * Installing a new APK clears all downloaded copies.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    // Raise this by 1 whenever the Android part changes in a way the web part needs (a new plugin,
    // permission or method here). Phones with a lower level then ask for a new APK.
    static final int NATIVE_LEVEL = 1;

    private static final String STORE = "app_updates";
    private static final int TRIAL_MS = 40000;
    private static final int MAX_STARTS = 2;
    private static final long MAX_ZIP = 60L * 1024 * 1024;
    private static final long MAX_UNZIPPED = 250L * 1024 * 1024;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable trialOver = this::endTrial;

    // ---------- Which copy to open ----------

    private static SharedPreferences store(Context c) {
        return c.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static File root(Context c) {
        return new File(c.getFilesDir(), "updates");
    }

    private static boolean usable(Context c, String version) {
        return !version.isEmpty() && new File(root(c), version + "/index.html").isFile();
    }

    /** Runs before the app page opens. "current" is empty when the copy inside the APK is used. */
    static synchronized void chooseCopy(Context c) {
        SharedPreferences s = store(c);
        SharedPreferences.Editor e = s.edit();
        String build = "";
        try {
            PackageInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            build = PackageInfoCompat.getLongVersionCode(info) + "/" + info.lastUpdateTime;
        } catch (Exception ignored) {}

        String current = "";
        if (!build.equals(s.getString("build", ""))) {
            // First start, or a new APK was installed: its own copy is the newest
            e.clear().putString("build", build);
        } else {
            current = s.getString("current", "");
            String previous = s.getString("previous", "");
            String next = s.getString("next", "");
            boolean trial = s.getBoolean("trial", false);
            int starts = s.getInt("starts", 0);
            if (usable(c, next)) {
                if (!trial) previous = current;
                current = next;
                trial = true;
                starts = 0;
            }
            if (trial && starts >= MAX_STARTS) {
                reject(s, e, current);
                current = previous;
                trial = false;
            }
            if (!current.isEmpty() && !usable(c, current)) {
                current = "";
                trial = false;
            }
            e.remove("next").putString("current", current).putString("previous", previous);
            e.putBoolean("trial", trial).putInt("starts", trial ? starts + 1 : 0);
        }
        e.commit();
        c.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(WebView.CAP_SERVER_PATH, current.isEmpty() ? "" : new File(root(c), current).getPath())
            .commit();
    }

    private static void reject(SharedPreferences s, SharedPreferences.Editor e, String version) {
        Set<String> bad = new HashSet<>(s.getStringSet("bad", new HashSet<>()));
        bad.add(version);
        e.putStringSet("bad", bad).putBoolean("wentBack", true);
    }

    @Override
    public void load() {
        watchTrial();
        worker.execute(this::cleanUp);
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(trialOver);
        worker.shutdown();
    }

    private void watchTrial() {
        main.removeCallbacks(trialOver);
        if (store(getContext()).getBoolean("trial", false)) main.postDelayed(trialOver, TRIAL_MS);
    }

    private void endTrial() {
        SharedPreferences s = store(getContext());
        if (!s.getBoolean("trial", false)) return;
        // A page in the background is paused by Android, so its silence says nothing
        if (!getActivity().hasWindowFocus()) {
            main.postDelayed(trialOver, TRIAL_MS);
            return;
        }
        SharedPreferences.Editor e = s.edit();
        reject(s, e, s.getString("current", ""));
        e.putString("current", s.getString("previous", "")).putBoolean("trial", false).commit();
        openChosenCopy();
    }

    private void openChosenCopy() {
        chooseCopy(getContext());
        String current = store(getContext()).getString("current", "");
        if (current.isEmpty()) bridge.setServerAssetPath("public");
        else bridge.setServerBasePath(new File(root(getContext()), current).getPath());
        watchTrial();
    }

    private void cleanUp() {
        SharedPreferences s = store(getContext());
        File[] all = root(getContext()).listFiles();
        if (all == null) return;
        for (File f : all) {
            String n = f.getName();
            if (!n.equals(s.getString("current", "")) && !n.equals(s.getString("previous", "")) && !n.equals(s.getString("next", ""))) delete(f);
        }
    }

    // ---------- Called by the page ----------

    /** The page has opened and shows the questions: keep this copy. */
    @PluginMethod
    public void ready(PluginCall call) {
        main.removeCallbacks(trialOver);
        SharedPreferences s = store(getContext());
        JSObject result = new JSObject();
        result.put("wentBack", s.getBoolean("wentBack", false));
        s.edit().putBoolean("trial", false).putInt("starts", 0).remove("wentBack").commit();
        call.resolve(result);
    }

    /** Opens the downloaded copy now. */
    @PluginMethod
    public void restart(PluginCall call) {
        call.resolve();
        main.post(this::openChosenCopy);
    }

    /**
     * Looks for a newer copy and downloads it.
     * status: "current", "ready" (opens at the next start), "needs-apk" or "skipped" (it failed on this phone before).
     */
    @PluginMethod
    public void check(PluginCall call) {
        String site = call.getString("site", "");
        long running = Long.parseLong(call.getString("running", "0"));
        boolean test = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        String testSite = test ? getActivity().getIntent().getStringExtra("site") : null;
        String from = testSite != null ? testSite : site;
        worker.execute(() -> {
            try {
                if (testSite == null && !from.startsWith("https://")) throw new IOException("Not a secure address");
                JSObject result = new JSObject();
                result.put("status", update(from, running));
                call.resolve(result);
            } catch (Exception ex) {
                call.reject(ex.getMessage() == null ? ex.toString() : ex.getMessage());
            }
        });
    }

    private String update(String site, long running) throws Exception {
        JSONObject info = new JSONObject(new String(download(site + "app/update.json?t=" + System.currentTimeMillis(), 10000), "UTF-8"));
        long version = info.getLong("version");
        String name = String.valueOf(version);
        SharedPreferences s = store(getContext());
        if (version <= running) return "current";
        if (s.getStringSet("bad", new HashSet<>()).contains(name)) return "skipped";
        if (info.getInt("native") > NATIVE_LEVEL) return "needs-apk";
        if (name.equals(s.getString("next", "")) && usable(getContext(), name)) return "ready";

        byte[] zip = download(site + "app/hse10k-" + name + ".zip", MAX_ZIP);
        StringBuilder hash = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(zip)) hash.append(String.format(Locale.ROOT, "%02x", b));
        if (!hash.toString().equals(info.getString("sha256"))) throw new IOException("The download is not complete");

        File part = new File(root(getContext()), name + ".part");
        File done = new File(root(getContext()), name);
        delete(part);
        delete(done);
        unzip(zip, part);
        if (!new File(part, "index.html").isFile() || !part.renameTo(done)) {
            delete(part);
            throw new IOException("The update could not be saved");
        }
        s.edit().putString("next", name).commit();
        cleanUp();
        return "ready";
    }

    // ---------- Files ----------

    private static byte[] download(String address, long limit) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                copy(in, out, limit);
            }
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private static long copy(InputStream in, OutputStream out, long limit) throws IOException {
        byte[] buffer = new byte[65536];
        long total = 0;
        for (int n; (n = in.read(buffer)) > 0; ) {
            total += n;
            if (total > limit) throw new IOException("The file is too large");
            out.write(buffer, 0, n);
        }
        return total;
    }

    private static void unzip(byte[] zip, File target) throws IOException {
        String base = target.getCanonicalPath() + File.separator;
        long left = MAX_UNZIPPED;
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                File file = new File(target, entry.getName());
                if (!file.getCanonicalPath().startsWith(base)) throw new IOException("Unexpected file name");
                if (entry.isDirectory()) continue;
                file.getParentFile().mkdirs();
                try (FileOutputStream out = new FileOutputStream(file)) {
                    left -= copy(in, out, left);
                    out.getFD().sync();
                }
            }
        }
    }

    private static void delete(File f) {
        File[] inside = f.listFiles();
        if (inside != null) for (File x : inside) delete(x);
        f.delete();
    }
}
