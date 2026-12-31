package fr.aurora.telephone.ui;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.ProxyFileDescriptorCallback;
import android.os.storage.StorageManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.OsConstants;
import android.util.Log;
import android.webkit.WebSettings;

import fr.aurora.telephone.ShellApp;
import fr.aurora.telephone.backend.DiagnosticRedactor;
import fr.aurora.telephone.backend.ResumedFilm;

import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * A film for a player that reads no place it is told ({@link ExternalPlayer}): one that begins there by itself
 * ({@link ResumedFilm}), read as a file. Android keeps Aurora alive for as long as that player has it open. Closed
 * meanwhile, Aurora finds the film again by what its address says; and only that player may read it.
 */
public final class FilmProvider extends ContentProvider {
    /** La sonde. */
    static final class Sonde {
        static volatile String doing;
        static volatile long since;
        static volatile int count;
        static volatile String last = "";

        static void said(String what) {
            Log.i(ShellApp.TAG, "sonde " + what);
        }

        static void begins(String what) {
            since = android.os.SystemClock.uptimeMillis();
            doing = what;
            count++;
        }

        static void ends(int read, int asked) {
            long took = android.os.SystemClock.uptimeMillis() - since;
            last = doing + " = " + read + ", " + took + " ms";
            doing = null;
            if (took > 300 || read != asked) said(last);
        }

        static {
            Thread watch = new Thread(() -> {
                String told = "";
                long stuck = 0;
                int times = 0;
                while (true) {
                    android.os.SystemClock.sleep(1000);
                    String now = doing;
                    long from = since;
                    if (now != null && android.os.SystemClock.uptimeMillis() - from > 1500) {
                        times = from == stuck ? times + 1 : 0;
                        stuck = from;
                        said("BLOQUÉ dans " + now + " depuis " + (android.os.SystemClock.uptimeMillis() - from) + " ms");
                        if (times % 5 == 0) stack(reading().getLooper().getThread());
                    } else {
                        String line = count + " lectures, la dernière : " + last;
                        if (!line.equals(told)) said(line);
                        told = line;
                    }
                }
            }, "sonde");
            watch.setDaemon(true);
            watch.start();
        }

        static void stack(Thread thread) {
            StringBuilder out = new StringBuilder("fil " + thread.getName() + " " + thread.getState());
            StackTraceElement[] steps = thread.getStackTrace();
            for (int i = 0; i < Math.min(12, steps.length); i++) out.append(" < ").append(steps[i].getClassName().replaceAll(".*\\.", "")).append('.').append(steps[i].getMethodName());
            said(out.toString());
        }
    }

    /** Longer, and the film goes by its own address: from its beginning, rather than nothing on the screen. */
    private static final int PREPARE_MS = 5_000;
    /** Nobody opened it: the account's place goes back. */
    private static final int UNUSED_MS = 10_000;

    private static Handler reading;
    private static Uri given;
    private static ResumedFilm film;
    /** How many times it is open now. */
    private static int open;

    /** @return null when it cannot begin there by itself, or not soon enough. Never on the main thread. */
    static Uri prepare(Context context, String url, String title, double startSeconds) {
        Sonde.said("prépare " + startSeconds);
        long asked = android.os.SystemClock.uptimeMillis();
        ResumedFilm made = make(context, url, startSeconds);
        Sonde.said("préparé en " + (android.os.SystemClock.uptimeMillis() - asked) + " ms : " + (made == null ? "non" : made.size() + " octets"));
        if (made == null) return null;
        String name = (title == null || title.isEmpty() ? "Aurora" : title) + (made.type().endsWith("mp4") ? ".mp4" : ".mkv");
        Uri address = new Uri.Builder().scheme("content").authority(context.getPackageName() + ".film").appendPath(name)
            .appendQueryParameter("url", url).appendQueryParameter("from", String.valueOf(startSeconds)).build();
        keep(address, made);
        reading().postDelayed(() -> {
            if (!isOpen()) { Sonde.said("pas ouvert : repos"); made.rest(); }
        }, UNUSED_MS);
        return address;
    }

    /** Lets the account go, until the film is read. */
    public static void rest() {
        ResumedFilm last = kept(null);
        if (last != null) reading().post(() -> { Sonde.said("Aurora revient : repos"); last.rest(); });
    }

    private static ResumedFilm make(Context context, String url, double startSeconds) {
        ResumedFilm made = new ResumedFilm(url, startSeconds, WebSettings.getDefaultUserAgent(context));
        try {
            if (made.prepare(PREPARE_MS)) return made;
            Log.i(ShellApp.TAG, "film: this one cannot begin at a place");
        } catch (IOException | RuntimeException e) {
            Log.w(ShellApp.TAG, "film: " + DiagnosticRedactor.redact(e.toString()));
        }
        made.close();
        return null;
    }

    private static synchronized void keep(Uri address, ResumedFilm made) {
        if (film != null) film.close();
        given = address;
        film = made;
        open = 0;
    }

    private static synchronized ResumedFilm kept(Uri address) {
        return address == null || address.equals(given) ? film : null;
    }

    private static synchronized boolean isOpen() {
        return open > 0;
    }

    private static synchronized void opened(ResumedFilm one, int more) {
        if (one != film) return;
        open += more;
        Sonde.said("ouvertures : " + open);
        if (open == 0) one.rest();
    }

    /** One thread reads the film, for every hand of the player. */
    private static synchronized Handler reading() {
        if (reading == null) {
            HandlerThread thread = new HandlerThread("film-read");
            thread.start();
            reading = new Handler(thread.getLooper());
        }
        return reading;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri address, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        Sonde.said("openFile par " + getCallingPackage());
        ResumedFilm kept = kept(address);
        if (kept == null) {
            try {
                kept = make(getContext(), address.getQueryParameter("url"), Double.parseDouble(address.getQueryParameter("from")));
            } catch (RuntimeException notOurs) {
                kept = null;
            }
            if (kept == null) throw new FileNotFoundException("This film cannot be read again");
            keep(address, kept);
        }
        ResumedFilm one = kept;
        opened(one, 1);
        try {
            return getContext().getSystemService(StorageManager.class).openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY, new ProxyFileDescriptorCallback() {
                @Override
                public long onGetSize() {
                    Sonde.said("taille");
                    return one.size();
                }

                @Override
                public int onRead(long offset, int size, byte[] data) throws ErrnoException {
                    try {
                        Sonde.begins("lire " + offset + "+" + size);
                        int read = one.read(offset, data, size);
                        Sonde.ends(read, size);
                        return read;
                    } catch (IOException | RuntimeException e) {
                        Sonde.ends(-1, size);
                        Log.w(ShellApp.TAG, "film: " + DiagnosticRedactor.redact(e.toString()));
                        throw new ErrnoException("read", OsConstants.EIO);
                    }
                }

                @Override
                public void onRelease() {
                    opened(one, -1);
                }
            }, reading());
        } catch (IOException e) {
            opened(one, -1);
            throw new FileNotFoundException(e.getMessage());
        }
    }

    @Override
    public String getType(Uri address) {
        String name = address.getLastPathSegment();
        return name != null && name.endsWith(".mp4") ? "video/mp4" : "video/x-matroska";
    }

    @Override
    public Cursor query(Uri address, String[] asked, String selection, String[] selectionArgs, String sortOrder) {
        MatrixCursor said = new MatrixCursor(asked == null ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : asked, 1);
        ResumedFilm kept = kept(address);
        said.newRow().add(OpenableColumns.DISPLAY_NAME, address.getLastPathSegment()).add(OpenableColumns.SIZE, kept == null ? null : kept.size())
            .add(MediaStore.MediaColumns.MIME_TYPE, getType(address));
        return said;
    }

    @Override
    public Uri insert(Uri address, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri address, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri address, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
