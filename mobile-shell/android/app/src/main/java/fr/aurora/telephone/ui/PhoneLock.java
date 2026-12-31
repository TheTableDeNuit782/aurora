package fr.aurora.telephone.ui;

import android.app.ActivityManager;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

import java.util.List;

import fr.aurora.telephone.ShellApp;

/**
 * The player's lock, closed, holds the whole phone (APK-MOBILE.md, 3.45 and 3.61), and asks nothing:
 *
 *   {@link PhoneScreen}   Android's bars away, the screen no longer turning; a finger that slips brings
 *                         the bars back for a moment, and leaves nothing
 *   {@link SmallWindow}   Home makes the film small, for a moment; under the recent apps, it goes on in its
 *                         card. An app still seen may open itself: Aurora takes the screen again. A call is
 *                         let through
 *
 * Without a small window (refused in Android's settings), the app is pinned: Android asks the user every
 * time (LockTaskController.startLockTaskMode), only a phone run by a company is spared it. « No »: the first
 * layer holds alone. Back is held by the page ({@link PhoneBack}). Letting go of a pin, Android may show its
 * own lock screen: that is the user's setting (« Ask for PIN before unpinning »), and no app can change it.
 */
final class PhoneLock extends PhonePart {
    /** An answer given once the lock is open is looked for this often, this many times. */
    private static final long LATE_MS = 1_000;
    private static final int LATE_TIMES = 60;
    /** Android opens no screen for half a second after Home (ActivityTaskManagerService.stopAppSwitches). */
    private static final long BACK_MS = 550;
    private static final long BACK_AGAIN_MS = 300;
    private static final int BACK_TIMES = 10;

    private final PhoneScreen screen;
    private final SmallWindow smallWindow;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable comeBack = this::comeBack;
    private boolean closed;
    /** This lock asked for the pin. The one the user made from the recent apps is never undone here. */
    private boolean asked;
    private int late;
    private boolean call;
    private int back;
    private long first = BACK_MS;
    private long again = BACK_AGAIN_MS;
    private int times = BACK_TIMES;
    private boolean keep;
    private boolean front;
    private boolean waiting;

    private static void note(String what) {
        Log.i(ShellApp.TAG, "sonde " + what);
    }

    @Override
    void onStart() {
        note("start");
    }

    @Override
    void onStop() {
        note("stop");
    }

    @Override
    void onUserLeaveHint() {
        note("hint");
    }

    PhoneLock(MainActivity app, PhoneScreen screen, SmallWindow smallWindow) {
        super(app);
        this.screen = screen;
        this.smallWindow = smallWindow;
    }

    /** `InlinePlayerLock` (inline-player-lock.ts) says it, closed then open. */
    @Override
    boolean onOrder(String order, List<?> args) {
        if (order.equals("smallWindowEmpty")) note("EMPTY");
        if (!order.equals("lock")) return false;
        if (args.size() > 5) {
            first = ((Number) args.get(1)).longValue();
            again = ((Number) args.get(2)).longValue();
            times = ((Number) args.get(3)).intValue();
            keep = Boolean.TRUE.equals(args.get(4));
            front = Boolean.TRUE.equals(args.get(5));
        }
        if (!args.isEmpty() && Boolean.TRUE.equals(args.get(0))) close();
        else open();
        return true;
    }

    /** A page starts unlocked, whatever the one before it said. */
    @Override
    void onPage(WebView page) {
        open();
    }

    @Override
    void onRendererGone(boolean crashed, boolean visible) {
        open();
    }

    @Override
    void onCall(boolean on) {
        call = on;
    }

    @Override
    void onSmallWindow(boolean on) {
        note("pip" + (on ? "+" : "-"));
        watch();
    }

    /** All that Android says of the recent apps: until he chooses there, it neither pauses the app nor makes it small. */
    @Override
    void onWindowFocus(boolean on) {
        note("main" + (on ? "+" : "-"));
        watch();
    }

    @Override
    void onDestroy() {
        handler.removeCallbacksAndMessages(null);
    }

    private void close() {
        if (closed) return;
        closed = true;
        handler.removeCallbacksAndMessages(null);
        screen.lock(true);
        if (smallWindow.hold(true) || pinned()) return;
        asked = true;
        pin(true);
    }

    private void open() {
        if (!closed) return;
        closed = false;
        screen.lock(false);
        smallWindow.hold(false);
        late = 0;
        letGo();
    }

    private void watch() {
        boolean away = closed && away();
        if (keep && away && waiting) return;
        handler.removeCallbacks(comeBack);
        waiting = away;
        back = 0;
        if (away) handler.postDelayed(comeBack, first);
    }

    private boolean away() {
        return app.isInPictureInPictureMode() || app.seen() && !app.hasWindowFocus();
    }

    /** Over Android's own screens, as if its icon had been touched. Under its notifications, it changes nothing. */
    private void comeBack() {
        if (!closed || call || !away()) {
            waiting = false;
            return;
        }
        note("essai" + back + (app.isInPictureInPictureMode() ? "p" : ""));
        try {
            if (front) {
                for (ActivityManager.AppTask task : app.getSystemService(ActivityManager.class).getAppTasks())
                    if (task.getTaskInfo().taskId == app.getTaskId()) task.moveToFront();
            } else
            app.startActivity(new Intent(Intent.ACTION_MAIN).setClass(app, MainActivity.class));
        } catch (RuntimeException e) {
            Log.w(ShellApp.TAG, "lock: back", e);
        }
        if (++back < times) handler.postDelayed(comeBack, again);
        else {
            waiting = false;
            note("fini");
        }
    }

    /** Android's question can outlive the lock (the film ends under it): « OK » said then must hold nothing. */
    private void letGo() {
        if (!asked) return;
        if (pinned()) {
            asked = false;
            pin(false);
        } else if (late++ < LATE_TIMES) {
            handler.postDelayed(this::letGo, LATE_MS);
        } else {
            asked = false;
        }
    }

    private boolean pinned() {
        return app.getSystemService(ActivityManager.class).getLockTaskModeState()
            != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    /** A phone that forbids it keeps the first layer; a film never stops for it. */
    private void pin(boolean on) {
        try {
            if (on) app.startLockTask();
            else app.stopLockTask();
        } catch (RuntimeException e) {
            Log.w(ShellApp.TAG, "lock: pin " + on, e);
        }
    }
}
