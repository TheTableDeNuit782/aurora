package fr.aurora.telephone.trial;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

/**
 * The other player of a simulated phone, in the trial app alone (android-bridge.mjs): it says the place it was
 * handed, in the words VLC, MX Player and Samsung's player read, then closes and answers as VLC does.
 */
public final class ToldPlayer extends Activity {
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent told = getIntent();
        Log.i("ToldPlayer", "position " + told.getIntExtra("position", -1)
            + ", resume_position " + told.getLongExtra("resume_position", -1));
        setResult(RESULT_OK, new Intent()
            .putExtra("extra_uri", told.getDataString())
            .putExtra("extra_position", 42_000L)
            .putExtra("extra_duration", 50_000L));
        finish();
    }
}
