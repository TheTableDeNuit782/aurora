/** `node --test mobile-shell/tools/*.test.mjs`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { androidPicturesOf, doorOf, drawnOf, flicksOf, launchOf, memoryOf, picturesOf, placeOf, spread } from './a55-session.mjs';

test('an opening: how the app was started, and its first picture', () => {
    const said = 'Starting: Intent { cmp=aurora.app/fr.aurora.telephone.ui.MainActivity }\nStatus: ok\nLaunchState: COLD\nTotalTime: 1362\nWaitTime: 1363\nComplete';
    assert.deepEqual(launchOf(said), { state: 'COLD', first: 1362 });
    // Already in front: Android gives no time, and none is made up.
    assert.deepEqual(launchOf('Warning: Activity not started, intent has been delivered'), { state: 'UNKNOWN', first: NaN });
});

test('the page is ready when Android says so, never before', () => {
    const line = (time) => `12-23 20:55:01.123  1500  1530 I ActivityTaskManager: Fully drawn aurora.app/fr.aurora.telephone.ui.MainActivity: ${time}`;
    assert.equal(drawnOf(line('+853ms')), 853);
    assert.equal(drawnOf(line('+1s53ms')), 1053);
    assert.equal(drawnOf('I ActivityTaskManager: Displayed aurora.app/fr.aurora.telephone.ui.MainActivity: +441ms'), null);
    assert.equal(drawnOf('I ActivityTaskManager: Fully drawn com.android.chrome/.Main: +300ms'), null);
});

test('the pictures and the memory, as Android tells them', () => {
    const pictures = 'Total frames rendered: 412\nJanky frames: 9 (2.18%)\nJanky frames (legacy): 31 (7.52%)\n90th percentile: 12ms\n99th percentile: 48ms\n';
    assert.deepEqual(androidPicturesOf(pictures), { drawn: 412, late: 9, slowest: 48 });
    const memory = (chip) => `         Java Heap:     9216                          21000\n${chip}\n           TOTAL PSS:   100218            TOTAL RSS:   304656      TOTAL SWAP (KB):        0`;
    assert.deepEqual(memoryOf(memory('          Graphics:    20480                          20480')), { total: 98, chip: 20 });
    assert.deepEqual(memoryOf(memory('        GL mtrack    10240    10240        0        0')), { total: 98, chip: 10 });
    // A phone that does not tell the chip's part: « not told », which is not zero.
    assert.deepEqual(memoryOf(memory('')), { total: 98, chip: null });
});

test('a label is touched in its middle, in one language or the other, never a hidden one', () => {
    const node = (text, bounds, more = '') => `<node index="0" text="${text}" class="android.view.View" content-desc="" ${more} bounds="${bounds}" />`;
    const xml = `<hierarchy>${node('Débogage depuis un PC', '[0,0][0,0]')}${node('Débogage depuis un PC', '[40,900][700,960]')}${node('Débogage depuis un PC', '[900,900][1040,980]', 'checkable="true" checked="false"')}</hierarchy>`;
    const labels = ['Debugging from a PC', 'Débogage depuis un PC'];
    assert.deepEqual(placeOf(xml, labels), { x: 370, y: 930, on: false });
    assert.deepEqual(placeOf(xml, labels, 'checkable="true"'), { x: 970, y: 940, on: false });
    assert.equal(placeOf(xml.replace('checked="false"', 'checked="true"'), labels, 'checkable="true"').on, true);
    assert.equal(placeOf(xml, ['Débogage']), null);
    // A line of Settings says its count after its name.
    assert.deepEqual(placeOf(xml, ['Débogage'], '', true), { x: 370, y: 930, on: false });
    assert.equal(placeOf(xml, ['Débog'], '', true), null);
});

test('the middle, the smallest, the greatest; nothing out of a value not read', () => {
    assert.deepEqual(spread([900, 700, 800]), { median: 800, from: 700, to: 900 });
    assert.deepEqual(spread([10, 40, 20, 30]), { median: 25, from: 10, to: 40 });
    assert.throws(() => spread([700, NaN]), /Not every value was read/);
    assert.throws(() => spread([]), /Not every value was read/);
});

test('a late picture is counted at the phone’s own rhythm', () => {
    const at = (rhythm, ...late) => [...Array(20).fill(rhythm), ...late];
    assert.deepEqual(picturesOf(at(16.7)), { drawn: 20, rhythm: 16.7, late: 0, missed: 0, longest: 16.7 });
    assert.deepEqual(picturesOf(at(16.7, 33.4, 300)), { drawn: 22, rhythm: 16.7, late: 2, missed: 18, longest: 300 });
    // 16.7 ms is late on a screen of 120 pictures a second.
    assert.deepEqual(picturesOf(at(8.3, 16.7)), { drawn: 21, rhythm: 8.3, late: 1, missed: 1, longest: 16.7 });
});

test('the thumb goes up the middle of the screen, as many times as asked', () => {
    assert.equal(flicksOf(1080, 2340, 14), 'n=0; while [ $n -lt 14 ]; do input swipe 540 1685 540 632 250; sleep 0.3; n=$((n+1)); done');
});

test('a door is found by its whole name, and only when it is open', () => {
    const line = (name) => `0000000000000000: 00000002 00000000 00010000 0001 01 21534 @${name}\n`;
    const sockets = line('chrome_devtools_remote') + line('webview_devtools_remote_5186') + line('jdwp-control');
    assert.equal(doorOf(sockets, 'webview_devtools_remote_\\d+'), 'webview_devtools_remote_5186');
    assert.equal(doorOf(sockets, 'chrome_devtools_remote'), 'chrome_devtools_remote');
    for (const other of ['another_chrome_devtools_remote', 'chrome_devtools_remote_2']) assert.equal(doorOf(line(other), 'chrome_devtools_remote'), null);
});
