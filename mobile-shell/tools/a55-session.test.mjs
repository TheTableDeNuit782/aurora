/** `node --test mobile-shell/tools/*.test.mjs`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    alikeOf,
    androidPicturesOf,
    doorOf,
    drawnOf,
    flicksOf,
    launchOf,
    memoryOf,
    picturesOf,
    placeOf,
    spread,
    switchOf,
} from './a55-session.mjs';
import {
    answerOf,
    askedOf,
    cornerOf,
    preparedOf,
    ROUND,
    WITHOUT,
    workOf,
} from './a55-gestures.mjs';

test('an opening: how the app was started, and its first picture', () => {
    const said =
        'Starting: Intent { cmp=aurora.app/fr.aurora.telephone.ui.MainActivity }\nStatus: ok\nLaunchState: COLD\nTotalTime: 1362\nWaitTime: 1363\nComplete';
    assert.deepEqual(launchOf(said), { state: 'COLD', first: 1362 });
    // Already in front: Android gives no time, and none is made up.
    assert.deepEqual(
        launchOf('Warning: Activity not started, intent has been delivered'),
        { state: 'UNKNOWN', first: NaN }
    );
});

test('the page is ready when Android says so, never before', () => {
    const line = (time) =>
        `12-23 20:55:01.123  1500  1530 I ActivityTaskManager: Fully drawn aurora.app/fr.aurora.telephone.ui.MainActivity: ${time}`;
    assert.equal(drawnOf(line('+853ms')), 853);
    assert.equal(drawnOf(line('+1s53ms')), 1053);
    assert.equal(
        drawnOf(
            'I ActivityTaskManager: Displayed aurora.app/fr.aurora.telephone.ui.MainActivity: +441ms'
        ),
        null
    );
    assert.equal(
        drawnOf(
            'I ActivityTaskManager: Fully drawn com.android.chrome/.Main: +300ms'
        ),
        null
    );
});

test('the pictures and the memory, as Android tells them', () => {
    const pictures =
        'Total frames rendered: 412\nJanky frames: 9 (2.18%)\nJanky frames (legacy): 31 (7.52%)\n90th percentile: 12ms\n99th percentile: 48ms\n';
    assert.deepEqual(androidPicturesOf(pictures), {
        drawn: 412,
        late: 9,
        slowest: 48,
    });
    const memory = (chip) =>
        `         Java Heap:     9216                          21000\n${chip}\n           TOTAL PSS:   100218            TOTAL RSS:   304656      TOTAL SWAP (KB):        0`;
    assert.deepEqual(
        memoryOf(
            memory(
                '          Graphics:    20480                          20480'
            )
        ),
        { total: 98, chip: 20 }
    );
    assert.deepEqual(
        memoryOf(
            memory('        GL mtrack    10240    10240        0        0')
        ),
        { total: 98, chip: 10 }
    );
    // A phone that does not tell the chip's part: « not told », which is not zero.
    assert.deepEqual(memoryOf(memory('')), { total: 98, chip: null });
});

test('a label is touched in its middle, in one language or the other, never a hidden one', () => {
    const node = (text, bounds, more = '') =>
        `<node index="0" text="${text}" class="android.view.View" content-desc="" ${more} bounds="${bounds}" />`;
    const xml = `<hierarchy>${node('Débogage depuis un PC', '[0,0][0,0]')}${node('Débogage depuis un PC', '[40,900][700,960]')}${node('Débogage depuis un PC', '[900,900][1040,980]', 'checkable="true" checked="false"')}</hierarchy>`;
    const labels = ['Debugging from a PC', 'Débogage depuis un PC'];
    assert.deepEqual(placeOf(xml, labels), { x: 370, y: 930 });
    assert.deepEqual(placeOf(xml, labels, 'checkable="true"'), {
        x: 970,
        y: 940,
    });
    assert.equal(placeOf(xml, ['Débogage']), null);
    // A line of Settings says its count after its name.
    assert.deepEqual(placeOf(xml, ['Débogage'], '', true), { x: 370, y: 930 });
    assert.equal(placeOf(xml, ['Débog'], '', true), null);
});

test('a switch is found by the line of its label, whatever its own name is', () => {
    const node = (text, bounds, more) =>
        `<node index="0" text="${text}" class="android.view.View" content-desc="" ${more} bounds="${bounds}" />`;
    const line = (top, name, on) =>
        node(
            name,
            `[40,${top}][700,${top + 60}]`,
            'checkable="false" checked="false"'
        ) +
        node(
            '',
            `[900,${top + 30}][1040,${top + 110}]`,
            `checkable="true" checked="${on}"`
        );
    const labels = ['Debugging from a PC', 'Débogage depuis un PC'];
    const xml = `<hierarchy>${line(700, 'Wi-Fi', true)}${line(900, 'Débogage depuis un PC', false)}${line(1100, 'Autre', true)}</hierarchy>`;
    assert.deepEqual(switchOf(xml, labels, 120), { x: 970, y: 970 });
    assert.deepEqual(switchOf(xml, ['Wi-Fi'], 120), { x: 970, y: 770 });
    // Too far for its line, or a label that is not there: nothing to touch.
    assert.equal(switchOf(xml, labels, 30), null);
    assert.equal(switchOf(xml, ['Absent'], 120), null);
    // Two in reach: its own, not the first one written.
    assert.equal(switchOf(xml, labels, 300).y, 970);
    // The engine that does not say « checkable » says it by the class.
    const byClass = xml
        .replaceAll('checkable="true"', 'checkable="false"')
        .replace(
            /class="android.view.View"(?= content-desc="" checkable="false" checked="false" bounds="\[900,930\])/,
            'class="android.widget.Switch"'
        );
    assert.deepEqual(switchOf(byClass, labels, 120), { x: 970, y: 970 });
    assert.equal(
        switchOf(
            xml.replaceAll('checkable="true"', 'checkable="false"'),
            labels,
            120
        ),
        null
    );
    assert.deepEqual(
        alikeOf(
            line(900, 'Débogage depuis un PC, éteint', false) +
                node('Autre', '[0,0][9,9]', 'checkable="false"'),
            labels
        ),
        [
            'android.view.View ; Débogage depuis un PC, éteint ;  ; false ; false ; [40,900][700,960]',
            'android.view.View ;  ;  ; true ; false ; [900,930][1040,1010]',
        ]
    );
});

test('the middle, the smallest, the greatest; nothing out of a value not read', () => {
    assert.deepEqual(spread([900, 700, 800]), {
        median: 800,
        from: 700,
        to: 900,
    });
    assert.deepEqual(spread([10, 40, 20, 30]), {
        median: 25,
        from: 10,
        to: 40,
    });
    assert.throws(() => spread([700, NaN]), /Not every value was read/);
    assert.throws(() => spread([]), /Not every value was read/);
});

test('a late picture is counted at the phone’s own rhythm', () => {
    const at = (rhythm, ...late) => [...Array(20).fill(rhythm), ...late];
    assert.deepEqual(picturesOf(at(16.7)), {
        drawn: 20,
        rhythm: 16.7,
        late: 0,
        missed: 0,
        longest: 16.7,
    });
    assert.deepEqual(picturesOf(at(16.7, 33.4, 300)), {
        drawn: 22,
        rhythm: 16.7,
        late: 2,
        missed: 18,
        longest: 300,
    });
    // 16.7 ms is late on a screen of 120 pictures a second.
    assert.deepEqual(picturesOf(at(8.3, 16.7)), {
        drawn: 21,
        rhythm: 8.3,
        late: 1,
        missed: 1,
        longest: 16.7,
    });
});

test('the thumb goes up the middle of the screen, as many times as asked', () => {
    assert.equal(
        flicksOf(1080, 2340, 14),
        'n=0; while [ $n -lt 14 ]; do input swipe 540 1685 540 632 250; sleep 0.3; n=$((n+1)); done'
    );
});

test('a door is found by its whole name, and only when it is open', () => {
    const line = (name) =>
        `0000000000000000: 00000002 00000000 00010000 0001 01 21534 @${name}\n`;
    const sockets =
        line('chrome_devtools_remote') +
        line('webview_devtools_remote_5186') +
        line('jdwp-control');
    assert.equal(
        doorOf(sockets, 'webview_devtools_remote_\\d+'),
        'webview_devtools_remote_5186'
    );
    assert.equal(
        doorOf(sockets, 'chrome_devtools_remote'),
        'chrome_devtools_remote'
    );
    for (const other of [
        'another_chrome_devtools_remote',
        'chrome_devtools_remote_2',
    ])
        assert.equal(doorOf(line(other), 'chrome_devtools_remote'), null);
});

test('when Android was asked, where its page begins, how its code is kept', () => {
    const line = (time, what) =>
        `         ${time}  1500  1530 I ActivityTaskManager: ${what}\n`;
    const started =
        'START u0 {flg=0x10000000 cmp=aurora.app/fr.aurora.telephone.ui.MainActivity} with LAUNCH_MULTIPLE';
    assert.equal(
        askedOf(
            line(
                '1798775000.100',
                started.replace('aurora.app', 'com.android.chrome')
            ) + line('1798775001.250', started)
        ),
        1798775001250
    );
    assert.equal(
        askedOf(
            line(
                '1798775001.250',
                'Displayed aurora.app/fr.aurora.telephone.ui.MainActivity: +441ms'
            )
        ),
        null
    );
    const xml =
        '<node class="android.widget.FrameLayout" bounds="[0,0][1080,2340]"><node class="android.webkit.WebView" text="Aurora" bounds="[0,96][1080,2340]">';
    assert.deepEqual(cornerOf(xml), { x: 0, y: 96 });
    assert.equal(cornerOf(xml.replace('webkit.WebView', 'view.View')), null);
    assert.equal(
        preparedOf(
            '  [aurora.app]\n    path: /data/app/base.apk\n      arm64: [status=speed-profile] [reason=install-dm]'
        ),
        'speed-profile'
    );
    assert.equal(preparedOf(''), 'pas dit');
});

test('the work between two readings of the page’s counters, in ms', () => {
    const read = (...values) =>
        [
            'ScriptDuration',
            'RecalcStyleDuration',
            'LayoutDuration',
            'TaskDuration',
        ].map((name, at) => ({ name, value: values[at] }));
    assert.deepEqual(workOf(read(1, 2, 3, 4), read(1.25, 2.1, 3.05, 4.5)), {
        code: 250,
        style: 100,
        place: 50,
        all: 500,
    });
    // A counter that is not there is not zero.
    assert.ok(Number.isNaN(workOf(read(1, 2, 3, 4), []).code));
});

test('the synthetic provider has as many titles as a real one, each in its category', () => {
    const ask = (said) =>
        answerOf(
            new URLSearchParams(said),
            'http://synthetic.invalid',
            () => 'signed in'
        );
    assert.equal(ask('action=get_account_info'), 'signed in');
    assert.deepEqual(ask('action=get_short_epg&stream_id=1'), {
        epg_listings: [],
    });
    for (const [kind, list, count, id] of [
        ['vod', 'get_vod_streams', 142, 'stream_id'],
        ['live', 'get_live_streams', 369, 'stream_id'],
        ['series', 'get_series', 97, 'series_id'],
    ]) {
        const categories = ask(`action=get_${kind}_categories`).map(
            ({ category_id }) => category_id
        );
        const titles = ask(`action=${list}`);
        assert.deepEqual(
            [
                new Set(categories).size,
                new Set(titles.map((title) => title[id])).size,
            ],
            [count, 4000]
        );
        assert.ok(
            titles.every(({ category_id }) => categories.includes(category_id))
        );
        const one = ask(`action=${list}&category_id=${categories[1]}`);
        assert.ok(
            one.length > 1 &&
                one.length < 60 &&
                one.every(({ category_id }) => category_id === categories[1])
        );
    }
    const film = ask('action=get_vod_streams')[7];
    assert.deepEqual(
        ask(`action=get_vod_info&vod_id=${film.stream_id}`).movie_data,
        film
    );
});

test('each gesture of the round says what to touch and what must come of it', () => {
    assert.equal(new Set(ROUND.map(({ name }) => name)).size, ROUND.length);
    for (const { name, touch, seen, gone } of ROUND)
        assert.ok(touch && !seen !== !gone, name);
    // Each effect is taken off by rules the page's own cannot win over.
    for (const rules of Object.values(WITHOUT))
        assert.ok(rules.split(';').every((rule) => /!important/.test(rule)));
});
