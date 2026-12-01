package com.snip;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Set;

/** Pure retention decisions. The Android shell supplies snapshots and deletes files. */
final class FileRetentionPolicy {
    static final long SHARE_GRACE_MS = 24L * 60 * 60 * 1000;
    private static final String UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";

    static final class CachedFile {
        final String name;
        final long modifiedAt;
        CachedFile(String name, long modifiedAt) { this.name = name; this.modifiedAt = modifiedAt; }
    }

    static List<String> obsoleteSources(Collection<String> names, String committedSource, Set<String> inUse) {
        List<String> result = new ArrayList<>();
        // An absent/unreadable session is not evidence that its sources are disposable.
        if (committedSource == null) return result;
        for (String name : names)
            if (name.matches("source-" + UUID + "\\.png") && !name.equals(committedSource) && !inUse.contains(name))
                result.add(name);
        return result;
    }

    static List<String> expiredExports(Collection<CachedFile> files, Set<String> inUse, long now) {
        List<String> result = new ArrayList<>();
        for (CachedFile file : files)
            if (file.name.matches("snip-" + UUID + "\\.png") && !inUse.contains(file.name) &&
                    file.modifiedAt > 0 && now >= file.modifiedAt && now - file.modifiedAt >= SHARE_GRACE_MS)
                result.add(file.name);
        return result;
    }
}
