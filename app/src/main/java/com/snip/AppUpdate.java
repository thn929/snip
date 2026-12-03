package com.snip;

import android.net.Uri;
import org.json.JSONObject;

import javax.net.ssl.HttpsURLConnection;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;

final class AppUpdate {
    private static final String SITE = "https://snip.tuan.fyi";
    private static final int MAX_METADATA_BYTES = 4096;

    private AppUpdate() {}

    static Uri check(long installedVersion) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection)
                new URL(SITE + "/downloads/android-update.json").openConnection();
        try {
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            if (connection.getResponseCode() != 200) throw new IOException("Update check unavailable");

            JSONObject release;
            try (InputStream input = connection.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] chunk = new byte[1024];
                int count;
                while ((count = input.read(chunk)) != -1) {
                    if (body.size() + count > MAX_METADATA_BYTES) throw new IOException("Update metadata too large");
                    body.write(chunk, 0, count);
                }
                release = new JSONObject(new String(body.toByteArray(), StandardCharsets.UTF_8));
            }

            Object code = release.get("versionCode");
            String version = release.getString("versionName");
            String apkPath = "/downloads/snip-" + version + ".apk";
            if (!(code instanceof Integer) || (int) code < 1 || (int) code > 2100000000
                    || !version.matches("[A-Za-z0-9][A-Za-z0-9._-]*")
                    || !apkPath.equals(release.getString("apkPath"))) {
                throw new IOException("Invalid update metadata");
            }
            return (int) code > installedVersion ? Uri.parse(SITE + apkPath) : null;
        } finally {
            connection.disconnect();
        }
    }
}
