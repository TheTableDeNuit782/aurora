package fr.aurora.telephone.backend;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A film of the provider read at any place, by one connection at a time: the account has one place. What was read last
 * is kept: a player reads a film by several hands, which ask for the same pieces. One thread reads; any may cut.
 */
final class FilmBytes {

    private static final int PIECE = 64 * 1024;
    /** 8 MB. */
    private static final int KEPT = 128;
    /** So many pieces further, reading on is quicker than asking again. */
    private static final int NEAR = 16;

    private final String url;
    private final String userAgent;
    private final Map<Long, byte[]> pieces = new LinkedHashMap<Long, byte[]>(16, 0.75f, true) {
        private static final long serialVersionUID = 1L;

        @Override
        protected boolean removeEldestEntry(Map.Entry<Long, byte[]> eldest) {
            return size() > KEPT;
        }
    };
    private volatile HttpURLConnection connection;
    private volatile boolean closed;
    private InputStream in;
    /** The piece {@code in} comes to. */
    private long next;
    private long length = -1;

    FilmBytes(String url, String userAgent) {
        this.url = url;
        this.userAgent = userAgent;
    }

    long length() throws IOException {
        if (length < 0) piece(0);
        return length;
    }

    byte[] bytes(long at, int count) throws IOException {
        byte[] out = new byte[count];
        read(at, out, 0, count);
        return out;
    }

    void read(long at, byte[] into, int offset, int count) throws IOException {
        while (count > 0) {
            byte[] piece = piece(at / PIECE);
            int inside = (int) (at % PIECE);
            int read = Math.min(count, piece.length - inside);
            if (read <= 0) throw new EOFException("Past the end of the film");
            System.arraycopy(piece, inside, into, offset, read);
            at += read;
            offset += read;
            count -= read;
        }
    }

    /** Lets the account go, until the next read. */
    void rest() {
        HttpURLConnection open = connection;
        if (open != null) open.disconnect();
    }

    void close() {
        closed = true;
        rest();
    }

    private byte[] piece(long number) throws IOException {
        byte[] piece = pieces.get(number);
        for (int turn = 0; piece == null; turn++) {
            try {
                if (in == null || number < next || number - next > NEAR) open(number);
                for (byte[] read; next <= number; next++) {
                    read = nextPiece();
                    pieces.put(next, read);
                    if (next == number) piece = read;
                }
            } catch (IOException cut) {
                // A provider lets go of a film paused for long: it is asked again, once.
                rest();
                in = null;
                if (closed || turn > 0) throw cut;
            }
        }
        return piece;
    }

    private void open(long number) throws IOException {
        rest();
        in = null;
        long at = number * PIECE;
        HttpURLConnection opened = FilmConnection.open(url, "bytes=" + at + "-", userAgent, URL::openConnection, this::hold);
        String range = opened.getHeaderField("Content-Range");
        if (closed || opened.getResponseCode() != 206 || FilmConnection.startOf(range) != at) {
            opened.disconnect();
            throw new IOException("No place can be asked in this film");
        }
        long said = lengthIn(range);
        if (length >= 0 && said != length) throw new IOException("Another film came");
        length = said;
        in = opened.getInputStream();
        next = number;
    }

    private void hold(HttpURLConnection opening) throws IOException {
        if (closed) throw new IOException("Closed");
        connection = opening;
    }

    /** « bytes 1000-1999/5000 »: 5000. */
    private static long lengthIn(String range) throws IOException {
        try {
            return Long.parseLong(range.substring(range.lastIndexOf('/') + 1).trim());
        } catch (NumberFormatException unsaid) {
            throw new IOException("This film does not say its length");
        }
    }

    private byte[] nextPiece() throws IOException {
        byte[] piece = new byte[(int) Math.max(0, Math.min(PIECE, length - next * PIECE))];
        for (int read = 0; read < piece.length; ) {
            int more = in.read(piece, read, piece.length - read);
            if (more < 0) throw new EOFException("Cut short");
            read += more;
        }
        return piece;
    }
}
