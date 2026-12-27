const assert = require('node:assert/strict')
const code = require('fs').readFileSync(require.resolve('../contents/code/main.js'), 'utf8')
function signal() {
    let listeners = [];
    return {
        connect: f => listeners.push(f), emit: w => listeners.forEach(f => f(w))
    }
}
// Use a virtual clock to separate signal delivery from workspace updates.
function mockKWin() {
    let now = 0, timers = [], serial = 0
    class Timer {
        constructor() {
            timers.push(this);
            this.timeout = signal()
        }
        start() {
            this.active = true;
            this.at = now + this.interval
        }
        stop() {
            this.active = false
        }
    }
    function step() {
        const t = timers.filter(t => t.active).sort((a, b) => a.at - b.at)[0];
        if (!t) return false
            now = t.at;
        t.stop();
        t.timeout.emit();
        return true
    }
    function drain() {
        let n = 0;
        while (step()) assert(++n < 50)
    }
    const home = {id: 'home', name: 'Office'}, spare = {id: 'user', name: 'Spare'};
    const ws = {
        desktops: [home, spare],
        currentDesktop: home,
        stackingOrder: [],
        windowAdded: signal(),
        windowRemoved: signal(),
        isEffectActive: () => false,
        createDesktop(i, name) {
            this.desktops.splice(i, 0, {id: 'temp' + ++serial, name})
        },
        removeDesktop(d) {
            assert(!ws.stackingOrder.some(w => !w.deleted && w.desktops.includes(d)));
            this.desktops.splice(this.desktops.indexOf(d), 1)
        }
    }
    function add(d, cls, fullScreen = false) {
        const w = {
            desktops: [d],
            resourceClass: cls,
            internalId: cls,
            normalWindow: true,
            caption: cls,
            fullScreen,
            maximizeMode: 0,
            output: {geometry: {x: 0, y: 0, width: 900, height: 600}}
        };
        for (const s
                 of ['fullScreen', 'maximized', 'desktops', 'windowClass', 'caption',
                     'frameGeometry', 'output'])
            w[s + 'Changed'] = signal()
            ws.stackingOrder.push(w);
        ws.windowAdded.emit(w);
        return w
    }
    function start() {
        require('vm').runInNewContext(code, {
            workspace: ws,
            QTimer: Timer,
            registerShortcut() {},
            print: m => {
                throw Error(m)
            }
        })
    }
    return {
        home, spare, ws, drain, step, add, start
    }
}
function fixture(startup = false) {
    const {home, spare, ws, drain, step, add, start} = mockKWin()
    const a = add(home, 'app', true), b = add(home, 'other')
    const early = startup ? add(spare, 'konsole') : null
    start()
    if (startup) {
        close(early);
        drain();
        assert(!ws.desktops.includes(spare));
        return
    }
    drain()
    const temp = a.desktops[0];
    assert.notEqual(temp, home)
    function close(w) {
        ws.stackingOrder.splice(ws.stackingOrder.indexOf(w), 1);
        ws.windowRemoved.emit(w)
    }
    return {
        a, b, home, spare, temp, ws, drain, step, close, add
    }
}
for (const mode
         of ['late-close', 'close', 'move', 'restore', 'late-restore', 'excluded', 'user', 'tile',
             'overview', 'deleted', 'late-move', 'occupied']) {
    const {a, b, home, spare, temp, ws, drain, step, close, add} = fixture()
    const present = () => ws.desktops.includes(temp)
    switch (mode) {
        case 'late-close':
            ws.windowRemoved.emit(a);
            step();
            step();
            ws.stackingOrder.shift();
            break;
        case 'close':
            close(a);
            break;
        case 'deleted':
            a.deleted = true;
            ws.windowRemoved.emit(a);
            break;
        case 'move':
        case 'late-move':
            a.desktopsChanged.emit();
            if (mode === 'late-move') step();
            a.desktops = [spare];
            break;
        case 'restore':
        case 'late-restore':
            a.fullScreen = false;
            a.fullScreenChanged.emit();
            if (mode === 'late-restore') {
                a.frameGeometry = a.output.geometry;
                step();
                a.frameGeometry = null
            }
            drain();
            assert.equal(a.desktops[0], home);
            break;
        case 'excluded':
        case 'occupied': {
            const c = add(temp, mode === 'excluded' ? 'spectacle' : 'viewer');
            c.minimized = true;
            close(a);
            drain();
            assert(present());
            close(c);
            break
        }
        case 'user':
            close(b);
            close(a);
            drain();
            assert(!ws.desktops.includes(home));
            break;
        case 'tile': {
            const c = add(temp, 'editor');
            drain();
            const tile = c.desktops[0];
            assert.notEqual(tile, temp);
            close(c);
            drain();
            assert(!ws.desktops.includes(tile));
            close(a);
            break
        }
        case 'overview':
            ws.isEffectActive = () => true;
            close(a);
            step();
            assert(present());
            ws.isEffectActive = () => false;
            break
    }
    drain();
    assert(!present(), mode);
    assert(ws.desktops.includes(spare));
    console.log('PASS', mode)
}
for (const mode
         of ['terminal', 'quick', 'move-off', 'minimized', 'move-on-off', 'renamed', 'delayed',
             'unused']) {
    const {ws, add, close, drain, step, home} = fixture()
    const d = {id: 'manual', name: 'New desktop'};
    ws.desktops.push(d);
    ws.currentDesktop = d
    ws.stackingOrder[0].captionChanged.emit();
    drain();
    assert(ws.desktops.includes(d))
    if (mode === 'unused') {
        console.log('PASS unused');
        continue
    }
    const term = add(mode === 'move-on-off' ? home : d, 'konsole')
    if (mode === 'move-on-off') {
        term.desktops = [d];
        term.desktopsChanged.emit()
    }
    if (!['quick', 'move-on-off'].includes(mode)) drain();
    if (mode === 'minimized') {
        term.minimized = true;
        const c = add(d, 'viewer');
        close(c);
        drain();
        assert(ws.desktops.includes(d))
    }
    if (mode === 'renamed') d.name = 'Work';
    if (mode.startsWith('move-')) {
        term.desktops = [home];
        term.desktopsChanged.emit()
    } else if (mode === 'delayed') {
        ws.windowRemoved.emit(term);
        step();
        ws.stackingOrder.pop()
    } else
        close(term)
        drain();
    assert(!ws.desktops.includes(d), mode);
    console.log('PASS', mode)
}
{
    const {ws, close, a, b, home, temp, drain} = fixture()
    close(b);
    drain();
    assert(ws.desktops.includes(home))
    a.fullScreen = false;
    a.fullScreenChanged.emit();
    drain()
    assert.equal(a.desktops[0], home);
    assert(!ws.desktops.includes(temp));
    console.log('PASS reserved home')
}
{
    const {ws, close, a, b, home, spare, drain, add} = fixture()
    close(a);
    close(b);
    drain();
    assert(!ws.desktops.includes(home));
    assert.equal(ws.desktops.length, 1)
    const t = add(spare, 'konsole');
    drain();
    close(t);
    drain();
    assert.equal(ws.desktops[0], spare)
    ws.desktops.push({id: 'extra', name: 'New'});
    const c = add(ws.desktops[1], 'viewer');
    drain()
    assert.equal(ws.desktops[0], spare);
    console.log('PASS final desktop')
}
{
    const {ws, close, a, temp, drain} = fixture()
    const remove = ws.removeDesktop
    ws.removeDesktop = () => {
        ws.removeDesktop = remove
    };
    close(a);
    drain();
    assert(!ws.desktops.includes(temp));
    console.log('PASS retry removal')
}
fixture(true);
console.log('PASS startup close before timer')

// Reproduce a session reload with inferred return destinations.
function reload(startup, dedicatedOnly = false) {
    const {home, spare, ws, drain, add, start} = mockKWin()
    home.name = '▦ chatgpt';
    spare.name = '▦ chatgpt'
    const ff = {id: 'ff', name: '⛶ Firefox'}, gpt = {id: 'gpt', name: '⛶ ChatGPT'};
    ws.desktops = [home, ff, spare, gpt];
    const f = add(ff, 'firefox'), g = add(gpt, 'chatgpt')
    f.maximizeMode = g.maximizeMode = 3
    if (dedicatedOnly) {
        ws.desktops = [ff, gpt]
        ws.currentDesktop = ff
        start()
        drain();
        assert.equal(ws.desktops.length, 2);
        assert.equal(f.maximizeMode, 3)
        f.maximizeMode = 0;
        f.maximizedChanged.emit();
        drain()
        assert.equal(f.desktops[0], ff);
        assert.equal(ws.desktops.length, 2)
        console.log('PASS dedicated only')
        return
    }
    const helper = add(spare, 'chatgpt-helper')
    helper.resourceClass = 'chatgpt';
    helper.skipTaskbar = helper.skipPager = true;
    helper.skipSwitcher = false
    const regular = startup ? add(home, 'ordinary') : null
    start()

    drain()
    if (regular) {
        assert(ws.desktops.includes(home));
        ws.stackingOrder.splice(ws.stackingOrder.indexOf(regular), 1);
        ws.windowRemoved.emit(regular);
        drain()
    }
    assert(!ws.desktops.includes(home), 'empty tiled neighbor')
    assert(ws.desktops.includes(spare));
    assert.equal(helper.desktops[0], spare)
    assert.equal(f.maximizeMode, 3);
    assert.equal(g.maximizeMode, 3)
    f.maximizeMode = 0;
    f.maximizedChanged.emit();
    drain()
    assert.equal(f.desktops[0], ff)
    g.maximizeMode = 0;
    g.maximizedChanged.emit();
    drain()
    assert.equal(g.desktops[0], spare)
    console.log('PASS four desktops', startup ? 'close ordinary ChatGPT' : 'stale marker')
}
reload(true)
reload(false)
reload(false, true)
