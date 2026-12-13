package io.github.larkx.sth;

import java.net.URI;
import java.util.Set;

/** Check incoming intents and WebView navigations independently of Android's resolver. */
public final class WorkspaceLinks {
    private static final Set<String> PAGES = Set.of(
        "projects", "diaries", "jobs", "tasks", "settings", "research", "generations",
        "generation-batches", "generation-plans", "templates", "writing-requirements",
        "drafts", "chapters", "scenes", "characters", "entities", "sources", "judgments",
        "events", "narratives", "branches", "media", "compositions", "vault", "home", "recent"
    );
    private final String authority;

    public WorkspaceLinks(String origin) {
        authority = URI.create(origin).getRawAuthority();
    }

    public boolean sameOrigin(String value) {
        if (value == null) return false;
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) &&
                (authority.equalsIgnoreCase(uri.getRawAuthority()) || (authority + ":443").equalsIgnoreCase(uri.getRawAuthority()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    public boolean isPage(String value) {
        if (!sameOrigin(value)) return false;
        URI url = URI.create(value);
        String path = url.getRawPath();
        if (path.isEmpty() || path.equals("/")) return true;
        if (path.contains("//") || !url.normalize().getRawPath().equals(path)) return false;
        for (String segment : url.getPath().split("/", -1)) {
            if (segment.equals(".") || segment.equals("..") || segment.contains("\\")) return false;
        }
        return PAGES.contains(path.substring(1).split("/", 2)[0]);
    }
}
