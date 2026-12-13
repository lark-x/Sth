package io.github.larkx.sth;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Comparator;
import java.util.UUID;

/** Only confirmed new notes. One atomic file per step, isolated by workspace even after an APK upgrade. */
public final class NoteQueue {
    public static final int MAX_LENGTH = 100000;
    private static final Object MUTATIONS = new Object();
    private final File directory;

    public NoteQueue(File privateRoot, String origin) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(origin.getBytes(StandardCharsets.UTF_8));
            directory = new File(privateRoot, "capture-" + UUID.nameUUIDFromBytes(hash));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private File[] entries() throws IOException {
        if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory()) throw new IOException();
        File[] all = directory.listFiles((dir, name) -> name.endsWith(".note"));
        if (all == null) throw new IOException();
        Arrays.sort(all, Comparator.comparingLong(File::lastModified).thenComparing(File::getName));
        return all;
    }

    public int count() throws IOException { return entries().length; }

    public static boolean valid(String body) {
        return body != null && body.length() <= MAX_LENGTH && !body.trim().isEmpty() &&
            body.indexOf('\0') < 0 && StandardCharsets.UTF_8.newEncoder().canEncode(body) &&
            body.codePoints().anyMatch(c -> !Character.isSpaceChar(c) && !Character.isWhitespace(c) && c != 0xfeff);
    }

    // An Activity can be recreated after the write finishes but before the UI observes it.
    // Reusing the confirmed step also makes a replay after acknowledgement safe on the server.
    public void add(UUID id, String body) throws IOException {
        if (!valid(body)) throw new IllegalArgumentException();
        synchronized (MUTATIONS) {
            File target = new File(directory, id + ".note");
            if (target.exists()) {
                if (!new Entry(target).body.equals(body)) throw new IOException("Conflicting capture step");
                return;
            }
            if (count() >= 100) throw new IOException("Outbox full");
            write(new File(directory, id + ".tmp"), target, body);
        }
    }

    private void write(File tmp, File target, String body) throws IOException {
        try {
            try (FileOutputStream stream = new FileOutputStream(tmp)) {
                stream.write(body.getBytes(StandardCharsets.UTF_8));
                stream.getFD().sync();
            }
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(tmp.toPath());
        }
    }

    public static final class Entry {
        public final String stepId;
        public final String body;
        Entry(File file) throws IOException {
            stepId = file.getName().replace(".note", "");
            body = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            if (!valid(body)) throw new IOException();
        }
    }

    public Entry peek() throws IOException {
        File[] notes = entries();
        return notes.length == 0 ? null : new Entry(notes[0]);
    }

    public boolean confirm(String step) throws IOException {
        synchronized (MUTATIONS) {
            File[] notes = entries();
            if (notes.length == 0 || !notes[0].getName().equals(step + ".note")) return false;
            Files.delete(notes[0].toPath());
            return true;
        }
    }
}
