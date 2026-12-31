package fr.aurora.telephone.backend;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * An MP4 film that begins at a place ({@link ResumedFilm}): the film as it is, its index hidden, and another one after it,
 * where each track waits until the place, then goes on from there. Nothing in the film moves. A player cannot go back
 * before the place: its index no longer says what is there.
 */
final class ResumedMp4 {

    private static final int INDEX = 0x6D6F6F76; // moov
    private static final int FILM = 0x6D646174; // mdat
    private static final int FREE = 0x66726565; // free
    private static final int INDEX_HEAD = 0x6D766864; // mvhd
    private static final int IN_PIECES = 0x6D766578; // mvex
    private static final int TRACK = 0x7472616B; // trak
    private static final int TRACK_HEAD = 0x746B6864; // tkhd
    private static final int EDITS = 0x65647473; // edts
    private static final int EDIT_LIST = 0x656C7374; // elst
    private static final int MEDIA = 0x6D646961; // mdia
    private static final int MEDIA_HEAD = 0x6D646864; // mdhd
    private static final int LONGEST_INDEX = 32 * 1024 * 1024;

    /** A box: a size, a name, what it holds. */
    private static final class Box {
        final int name;
        final int start;
        final int body;
        final int end;

        Box(int name, int start, int body, int end) {
            this.name = name;
            this.start = start;
            this.body = body;
            this.end = end;
        }
    }

    private final ResumedFilm out;
    private final FilmBytes film;
    private ByteBuffer index;
    /** The film's own clock, and how long it lasts by it. */
    private long tick;
    private long length;
    private long place;

    ResumedMp4(ResumedFilm out) {
        this.out = out;
        this.film = out.film;
    }

    boolean prepare() throws IOException {
        long indexAt = -1;
        boolean pictures = false;
        for (long at = 0; indexAt < 0 || !pictures; ) {
            if (at + 16 > film.length()) return false;
            ByteBuffer head = ByteBuffer.wrap(film.bytes(at, 16));
            long size = head.getInt(0) & 0xFFFFFFFFL;
            int name = head.getInt(4);
            if (size == 1) size = head.getLong(8);
            // 0: until the end of the film, where nothing can be added.
            if (size < 8 || at + size > film.length()) return false;
            if (name == INDEX) {
                if (size > LONGEST_INDEX) return false;
                indexAt = at;
                index = ByteBuffer.wrap(film.bytes(at, (int) size));
            }
            pictures |= name == FILM;
            at += size;
        }
        byte[] waiting;
        try {
            waiting = waiting();
        } catch (IndexOutOfBoundsException broken) {
            return false;
        }
        if (waiting == null) return false;
        out.add(0, indexAt + 4);
        out.add(ByteBuffer.allocate(4).putInt(FREE).array());
        out.add(indexAt + 8, film.length());
        out.add(waiting);
        return true;
    }

    /** The index, each track waiting until the place; null when that cannot be said of this film. */
    private byte[] waiting() {
        List<Box> parts = inside(8, index.capacity());
        Box head = one(parts, INDEX_HEAD);
        if (head == null || one(parts, IN_PIECES) != null) return null;
        boolean wide = index.get(head.body) == 1;
        tick = index.getInt(head.body + (wide ? 20 : 12)) & 0xFFFFFFFFL;
        length = wide ? index.getLong(head.body + 24) : index.getInt(head.body + 16) & 0xFFFFFFFFL;
        place = Math.round(out.seconds * tick);
        if (place <= 0 || place >= length) return null;
        ByteArrayOutputStream all = new ByteArrayOutputStream(index.capacity() + 1024);
        for (Box part : parts) {
            if (part.name != TRACK) copy(all, part);
            else if (!track(all, part)) return null;
        }
        return box(INDEX, all);
    }

    private boolean track(ByteArrayOutputStream to, Box track) {
        List<Box> parts = inside(track.body, track.end);
        Box head = one(parts, TRACK_HEAD);
        Box media = one(parts, MEDIA);
        Box mediaHead = media == null ? null : one(inside(media.body, media.end), MEDIA_HEAD);
        if (head == null || mediaHead == null) return false;
        long mediaTick = index.getInt(mediaHead.body + (index.get(mediaHead.body) == 1 ? 20 : 12)) & 0xFFFFFFFFL;

        // It may wait already, and leave out a little of its beginning.
        long waits = 0;
        long begins = 0;
        Box edits = one(parts, EDITS);
        Box list = edits == null ? null : one(inside(edits.body, edits.end), EDIT_LIST);
        if (list != null) {
            boolean wide = index.get(list.body) == 1;
            int count = index.getInt(list.body + 4);
            if (count < 0 || count > 2) return false;
            for (int i = 0; i < count; i++) {
                int at = list.body + 8 + i * (wide ? 20 : 12);
                long from = wide ? index.getLong(at + 8) : index.getInt(at + 4);
                if (from >= 0 && i == count - 1) begins = from;
                else if (from == -1 && i == 0 && count == 2) waits = wide ? index.getLong(at) : index.getInt(at) & 0xFFFFFFFFL;
                else return false;
            }
        }
        if (waits >= place) {
            copy(to, track);
            return true;
        }
        ByteBuffer said = ByteBuffer.allocate(48);
        said.putInt(1 << 24).putInt(2);
        said.putLong(place).putLong(-1).putInt(1 << 16);
        said.putLong(length - place).putLong(begins + Math.round((double) (place - waits) * mediaTick / tick)).putInt(1 << 16);
        ByteArrayOutputStream lists = new ByteArrayOutputStream();
        lists.write(said.array(), 0, said.capacity());
        byte[] listed = box(EDIT_LIST, lists);
        ByteArrayOutputStream listedIn = new ByteArrayOutputStream();
        listedIn.write(listed, 0, listed.length);
        byte[] edited = box(EDITS, listedIn);

        ByteArrayOutputStream all = new ByteArrayOutputStream(track.end - track.start + edited.length);
        copy(all, head);
        all.write(edited, 0, edited.length);
        for (Box part : parts) if (part != head && part != edits) copy(all, part);
        byte[] whole = box(TRACK, all);
        to.write(whole, 0, whole.length);
        return true;
    }

    private List<Box> inside(int from, int to) {
        List<Box> parts = new ArrayList<Box>();
        for (int at = from; at + 8 <= to; ) {
            long size = index.getInt(at) & 0xFFFFFFFFL;
            if (size < 8 || at + size > to) throw new IndexOutOfBoundsException();
            parts.add(new Box(index.getInt(at + 4), at, at + 8, (int) (at + size)));
            at += (int) size;
        }
        return parts;
    }

    private static Box one(List<Box> parts, int name) {
        for (Box part : parts) if (part.name == name) return part;
        return null;
    }

    private void copy(ByteArrayOutputStream to, Box part) {
        to.write(index.array(), part.start, part.end - part.start);
    }

    private static byte[] box(int name, ByteArrayOutputStream inside) {
        return ByteBuffer.allocate(8 + inside.size()).putInt(8 + inside.size()).putInt(name).put(inside.toByteArray()).array();
    }
}
