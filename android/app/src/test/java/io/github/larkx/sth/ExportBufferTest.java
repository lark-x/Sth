package io.github.larkx.sth;

import org.junit.Test;
import java.io.ByteArrayOutputStream;
import java.util.UUID;
import static org.junit.Assert.*;

public class ExportBufferTest {
    private static final String ID = UUID.randomUUID().toString();
    private static final String HASH = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    @Test public void validatesBeforeSave() throws Exception {
        ExportBuffer file = new ExportBuffer(ID, "北港.md", 3, HASH);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        file.append(1, "YQ==");
        assertThrows(IllegalStateException.class, () -> file.save(out));
        assertThrows(IllegalArgumentException.class, () -> file.verify(2));
        assertThrows(IllegalArgumentException.class, () -> file.append(1, "YmM="));
        file.append(2, "YmM=");
        file.verify(3);
        file.save(out);
        assertEquals("abc", out.toString("UTF-8"));
    }
    @Test public void rejectsTampering() {
        assertThrows(IllegalArgumentException.class, () -> new ExportBuffer(ID, "../a.md", 1, HASH));
        assertThrows(IllegalArgumentException.class, () -> new ExportBuffer(ID, "a.apk", 1, HASH));
        assertThrows(IllegalArgumentException.class, () -> new ExportBuffer(ID, "a.html", 33554433, HASH));
        ExportBuffer file = new ExportBuffer(ID, "a.html", 3, HASH);
        file.append(1, "YWJk");
        assertThrows(IllegalArgumentException.class, () -> file.verify(2));
    }
}
