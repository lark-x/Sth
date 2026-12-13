package io.github.larkx.sth;

import java.io.IOException;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.Locale;

/** One bounded export. Bytes cannot leave the process until the server digest matches. */
final class ExportBuffer {
    final String id;
    final String name;
    final String mime;
    private final String digest;
    private final byte[] bytes;
    private int written;
    private int next = 1;
    private boolean verified;

    ExportBuffer(String id, String name, int size, String digest) {
        if (!id.matches("[a-f0-9-]{36}") || !digest.matches("[A-Fa-f0-9]{64}") ||
                size < 1 || size > 32 * 1024 * 1024 || name.startsWith(".") ||
                !name.matches("[^/\\\\\\p{Cntrl}]{1,255}\\.(md|html)")) {
            throw new IllegalArgumentException("Invalid export metadata");
        }
        this.id = id;
        this.name = name;
        this.mime = name.endsWith(".md") ? "text/markdown" : "text/html";
        this.digest = digest;
        this.bytes = new byte[size];
    }

    void append(int sequence, String data) {
        if (verified || data.length() > 32768 || sequence != next) throw new IllegalArgumentException();
        byte[] chunk = Base64.getDecoder().decode(data);
        if (chunk.length == 0 || written + chunk.length > bytes.length) throw new IllegalArgumentException();
        System.arraycopy(chunk, 0, bytes, written, chunk.length);
        written += chunk.length;
        next++;
    }

    void verify(int sequence) throws NoSuchAlgorithmException {
        if (verified || next != sequence || written != bytes.length) throw new IllegalArgumentException();
        StringBuilder hash = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) hash.append(String.format(Locale.ROOT, "%02x", b));
        if (!digest.equalsIgnoreCase(hash.toString())) throw new IllegalArgumentException("Digest mismatch");
        verified = true;
    }

    void save(OutputStream stream) throws IOException {
        if (!verified) throw new IllegalStateException();
        stream.write(bytes);
    }
}
