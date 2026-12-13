package io.github.larkx.sth;

import org.junit.Test;
import static org.junit.Assert.*;

public class WorkspaceLinksTest {
    private final WorkspaceLinks links = new WorkspaceLinks("https://author.example");
    @Test public void acceptsStableLinks() {
        for (String path : new String[]{"", "/", "/?projectId=123", "/diaries/1?revision=2#paragraph",
                "/projects/a?step=story&focusId=1", "/drafts/old", "/jobs/abc", "/projects/北港"}) {
            assertTrue(path, links.isPage("https://AUTHOR.example:443" + path));
        }
    }
    @Test public void rejectsSpoofedAndInternalDestinations() {
        for (String url : new String[]{null, "http://author.example/", "https://author.example.org/",
                "https://author.example:8443/", "https://user@author.example/", "https://author.example@evil.example/",
                "https://author.example/api/web/invoke", "https://author.example/.well-known/assetlinks.json",
                "https://author.example/diaries/../api", "https://author.example/projects/%2E%2E/api",
                "https://author.example/diaries%2F1", "https://author.example//example.org",
                "https://author.example/diaries/%5c", "javascript:alert(1)", "file:///diaries/1",
                "https://author.example/projectsXYZ", "https://author.example/diaries/%no"}) {
            assertFalse(url, links.isPage(url));
        }
    }
}
