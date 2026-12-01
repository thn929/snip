package com.snip;

import org.junit.Test;
import java.util.*;
import static org.junit.Assert.*;

public class FileRetentionPolicyTest {
    static final String A = "00000000-0000-0000-0000-000000000001";
    static final String B = "00000000-0000-0000-0000-000000000002";
    static final String C = "00000000-0000-0000-0000-000000000003";
    static String source(String id) { return "source-" + id + ".png"; }
    static String export(String id) { return "snip-" + id + ".png"; }

    @Test public void committedSourceAndPendingOrActiveImportsSurvive() {
        List<String> names = Arrays.asList(source(A), source(B), source(C));
        assertEquals(Collections.singletonList(source(C)),
                FileRetentionPolicy.obsoleteSources(names, source(A), Collections.singleton(source(B))));
        assertEquals(Arrays.asList(source(A), source(C)),
                FileRetentionPolicy.obsoleteSources(names, source(B), Collections.emptySet()));
    }
    @Test public void unknownSessionRetainsAllSources() {
        assertTrue(FileRetentionPolicy.obsoleteSources(Arrays.asList(source(A), source(B)), null, Collections.emptySet()).isEmpty());
    }
    @Test public void cleanupOnlyOwnsGeneratedFilesAndPreservesLegacyMigration() {
        List<String> names = Arrays.asList("source.png", "legacy.png", "session.json", "session.json.bak", "source-not-a-uuid.png", "../" + source(A));
        assertTrue(FileRetentionPolicy.obsoleteSources(names, "legacy.png", Collections.emptySet()).isEmpty());
        List<FileRetentionPolicy.CachedFile> files = new ArrayList<>();
        for (String name : Arrays.asList("snip-fixture.png", "snip-user-export.png", "unrelated.png", "../" + export(A)))
            files.add(new FileRetentionPolicy.CachedFile(name, 1));
        assertTrue(FileRetentionPolicy.expiredExports(files, Collections.emptySet(), Long.MAX_VALUE).isEmpty());
    }
    @Test public void sharedExportsExpireAtGraceBoundaryButActiveExportsNeverDo() {
        long now = FileRetentionPolicy.SHARE_GRACE_MS * 3;
        List<FileRetentionPolicy.CachedFile> files = Arrays.asList(
            new FileRetentionPolicy.CachedFile(export(A), now - FileRetentionPolicy.SHARE_GRACE_MS),
            new FileRetentionPolicy.CachedFile(export(B), now - FileRetentionPolicy.SHARE_GRACE_MS + 1),
            new FileRetentionPolicy.CachedFile(export(C), 1));
        assertEquals(Collections.singletonList(export(A)),
            FileRetentionPolicy.expiredExports(files, Collections.singleton(export(C)), now));
    }
    @Test public void unknownTimestampsAndClockRollbackAreConservative() {
        List<FileRetentionPolicy.CachedFile> files = Arrays.asList(
            new FileRetentionPolicy.CachedFile(export(A), 0),
            new FileRetentionPolicy.CachedFile(export(B), -1),
            new FileRetentionPolicy.CachedFile(export(C), Long.MAX_VALUE));
        assertTrue(FileRetentionPolicy.expiredExports(files, Collections.emptySet(), 100).isEmpty());
        assertTrue(FileRetentionPolicy.expiredExports(files, Collections.emptySet(), -1).isEmpty());
    }
}
