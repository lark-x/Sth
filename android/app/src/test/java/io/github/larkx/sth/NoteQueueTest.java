package io.github.larkx.sth;

import java.util.UUID;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public class NoteQueueTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();

    @Test public void coldRestartAndOriginChangeDoNotLoseOrMisrouteNotes() throws Exception {
        NoteQueue notes = new NoteQueue(folder.getRoot(), "https://one.invalid");
        UUID capture = UUID.randomUUID();
        String step = capture.toString();
        notes.add(capture, "北港\n返航🛶");
        assertEquals(0, new NoteQueue(folder.getRoot(), "https://two.invalid").count());
        notes = new NoteQueue(folder.getRoot(), "https://one.invalid");
        assertEquals("北港\n返航🛶", notes.peek().body);
        assertEquals(step, notes.peek().stepId);
        assertFalse(notes.confirm("../" + step));
        assertFalse(notes.confirm("unrelated"));
        assertTrue(notes.confirm(step));
        assertFalse(notes.confirm(step));
        assertNull(notes.peek());
    }

    @Test public void recreatedActivityPreservesStepAndCannotReplaceAQueuedBody() throws Exception {
        NoteQueue first = new NoteQueue(folder.getRoot(), "https://one.invalid");
        UUID step = UUID.randomUUID();
        first.add(step, "同一笔速记");
        NoteQueue second = new NoteQueue(folder.getRoot(), "https://one.invalid");
        second.add(step, "同一笔速记");
        assertEquals(1, first.count());
        assertThrows(java.io.IOException.class, () -> second.add(step, "不同内容"));
        assertEquals("同一笔速记", first.peek().body);
        assertTrue(second.confirm(step.toString()));
        first.add(step, "同一笔速记");
        assertEquals(step.toString(), second.peek().stepId);
        second.add(UUID.randomUUID(), "同一笔速记");
        assertEquals(2, first.count());
    }

    @Test public void invalidOrOversizeTextCannotBlockTheQueue() {
        assertFalse(NoteQueue.valid("　\n"));
        assertFalse(NoteQueue.valid("a\0b"));
        assertFalse(NoteQueue.valid("a\uD800"));
        assertTrue(NoteQueue.valid("雨".repeat(100000)));
        assertFalse(NoteQueue.valid("雨".repeat(100001)));
    }
}
