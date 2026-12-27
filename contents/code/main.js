// Fullscreen to New Desktop — KWin 6 (Plasma 6)
//
// Track prior occupancy by desktop ID and recover reserved labels on reload.

function cfg(key, fallback) {
    if (typeof readConfig !== "function") return fallback;
    const value = readConfig(key, fallback);
    if (typeof fallback === "boolean") return value === true || value === "true";
    return value;
}

const DEBUG = cfg("debugLogging", false);
const MANAGE_SCREEN_SIZED = cfg("manageScreenSized", true);
const SPACE_PREFIX = "⛶ ";
const TILE_PREFIX = "▦ ";

function log(message) {
    if (DEBUG) print("[fs2desktop] " + message);
}

const BUILTIN_EXCLUSIONS = [
    "spectacle", "org.kde.spectacle",
    "flameshot", "org.flameshot.flameshot",
    "ksnip", "org.ksnip.ksnip",
    "obs", "com.obsproject.studio",
    "kscreenlocker_greet",
    "xdg-desktop-portal-kde",
    "xdg-desktop-portal-gnome",
    "plasmashell", "org.kde.plasmashell",
    "kwin", "kwin_wayland", "kwin_x11",
];

const EXCLUSIONS = BUILTIN_EXCLUSIONS.concat(
    ("" + cfg("excludedClasses", "")).toLowerCase()
        .split(/[,\s]+/)
        .filter(function (value) { return value.length > 0; })
);

function windowId(window) {
    return "" + window.internalId;
}

function appClass(window) {
    return ("" + (window.resourceClass || window.resourceName || "")).toLowerCase();
}

function isExcluded(window) {
    const cls = ("" + (window.resourceClass || "")).toLowerCase();
    const name = ("" + (window.resourceName || "")).toLowerCase();
    return EXCLUSIONS.some(function (value) { return value === cls || value === name; });
}

function isEligible(window) {
    if (!window || window.deleted || !window.normalWindow || window.onAllDesktops || isExcluded(window)) return false;
    if (window.desktopWindow || window.dock || window.splash || window.utility) return false;
    if (window.onScreenDisplay || window.notification || window.criticalNotification) return false;
    if (window.tooltip || window.popupWindow) return false;
    return !(window.skipTaskbar && window.skipPager && window.skipSwitcher);
}

function isSpace(desktop) {
    return desktop && ("" + desktop.name).indexOf(SPACE_PREFIX) === 0;
}

function isTileDesktop(desktop) {
    return desktop && ("" + desktop.name).indexOf(TILE_PREFIX) === 0;
}

function desktopIndex(id) {
    for (let index = 0; index < workspace.desktops.length; index++) {
        if (workspace.desktops[index].id === id) return index;
    }
    return -1;
}

function desktopById(id) {
    const index = desktopIndex(id);
    return index >= 0 ? workspace.desktops[index] : null;
}

function desktopIds(window) {
    return window.desktops.map(function (desktop) { return desktop.id; });
}

function isOnDesktop(window, id) {
    return window.desktops.some(function (desktop) { return desktop.id === id; });
}

function windowsOnDesktop(id) {
    return workspace.stackingOrder.filter(function (window) { return window && !window.deleted && isOnDesktop(window, id); });
}

function windowById(id) {
    return workspace.stackingOrder.find(function (window) { return window && !window.deleted && windowId(window) === id; }) || null;
}

function screenGeometry(window) {
    if (window.output && window.output.geometry) return window.output.geometry;
    return workspace.clientArea(KWin.FullScreenArea, window);
}

function coversScreen(window) {
    const frame = window.frameGeometry;
    const screen = screenGeometry(window);
    if (!frame || !screen) return false;
    const tolerance = 1;
    return Math.abs(frame.x - screen.x) <= tolerance
        && Math.abs(frame.y - screen.y) <= tolerance
        && Math.abs(frame.width - screen.width) <= tolerance
        && Math.abs(frame.height - screen.height) <= tolerance;
}

function isActive(window) {
    return window.fullScreen || window.maximizeMode === 3
        || (MANAGE_SCREEN_SIZED && coversScreen(window));
}

function validDesktopIds(ids) {
    const result = [];
    ids.forEach(function (id) {
        if (desktopById(id) && result.indexOf(id) === -1) result.push(id);
    });
    return result;
}

function nearestNonSpace(spaceId) {
    const here = desktopIndex(spaceId);
    if (here < 0) return null;
    for (let index = here - 1; index >= 0; index--) {
        if (!isSpace(workspace.desktops[index])) return workspace.desktops[index];
    }
    for (let index = here + 1; index < workspace.desktops.length; index++) {
        if (!isSpace(workspace.desktops[index])) return workspace.desktops[index];
    }
    return null;
}

function fallbackDesktop(excludedId) {
    return workspace.desktops.find(function (desktop) {
        return desktop.id !== excludedId && !isSpace(desktop);
    }) || workspace.desktops.find(function (desktop) { return desktop.id !== excludedId; }) || null;
}

function homeIdsFor(window) {
    const ids = desktopIds(window).filter(function (id) {
        return !isSpace(desktopById(id));
    });
    if (ids.length > 0) return ids;
    if (workspace.currentDesktop && !isSpace(workspace.currentDesktop)) {
        return [workspace.currentDesktop.id];
    }
    const home = workspace.currentDesktop ? nearestNonSpace(workspace.currentDesktop.id) : null;
    return home ? [home.id] : [];
}

function createDesktopAfter(baseId, name) {
    const baseIndex = desktopIndex(baseId);
    const position = baseIndex >= 0 ? baseIndex + 1 : workspace.desktops.length;
    const previous = workspace.desktops.map(function (desktop) { return desktop.id; });
    workspace.createDesktop(position, name);
    const created = workspace.desktops.find(function (desktop) {
        return previous.indexOf(desktop.id) === -1 && desktop.name === name;
    });
    return created || null;
}

function setWindowDesktop(window, desktop) {
    if (!window || !desktop) return;
    if (window.desktops.length === 1 && window.desktops[0].id === desktop.id) return;
    window.desktops = [desktop];
    observeOccupancy(window);
}

function clearActiveState(window) {
    if (!window) return;
    if (window.fullScreen) window.fullScreen = false;
    if (window.maximizeMode !== 0) window.setMaximize(false, false);
}

function switchTo(desktop) {
    if (desktop && (!workspace.currentDesktop || workspace.currentDesktop.id !== desktop.id)) {
        workspace.currentDesktop = desktop;
    }
}

const occupiedOnce = new Set();

function observeOccupancy(window) {
    if (!window || window.deleted || window.onAllDesktops || window.desktopWindow || window.dock) return;
    if (!window.normalWindow && !window.dialog && !window.utility) return;
    window.desktops.forEach(function (desktop) { occupiedOnce.add(desktop.id); });
}

const originalNames = new Map();

function rememberUserDesktop(desktop) {
    if (!originalNames.has(desktop.id)) {
        originalNames.set(desktop.id, desktop.name);
    }
}

// window id -> { spaceId, homeIds, inPlace }
const owners = {};
const attached = {};
const newWindows = {};
const activationRequests = {};
let applying = false;
let dirty = false;
let overviewWasActive = false;

function ownerForSpace(spaceId) {
    for (const id in owners) {
        if (owners[id].spaceId === spaceId) return { id: id, state: owners[id] };
    }
    return null;
}

function releaseOwnership(window) {
    const id = windowId(window);
    const state = owners[id] || null;
    delete owners[id];
    return state;
}

function isCompanion(window, owner) {
    if (!window || !owner) return false;
    if (window.transientFor && windowId(window.transientFor) === windowId(owner)) return true;
    const cls = appClass(window);
    return !cls && (!window.pid || !owner.pid || window.pid === owner.pid);
}

function attach(window) {
    if (!window || window.deleted) return;
    const id = windowId(window);
    if (attached[id]) return;
    attached[id] = true;
    window.fullScreenChanged.connect(function () {
        if (!applying) activationRequests[id] = true;
        scheduleReconcile("fullscreen");
    });
    window.maximizedChanged.connect(function () {
        if (!applying) activationRequests[id] = true;
        scheduleReconcile("maximize");
    });
    window.desktopsChanged.connect(function () {
        observeOccupancy(window);
        scheduleReconcile("desktops");
    });
    window.windowClassChanged.connect(function () { scheduleReconcile("class"); });
    window.captionChanged.connect(function () { scheduleReconcile("caption"); });
    window.frameGeometryChanged.connect(function () { scheduleReconcile("geometry"); });
    window.outputChanged.connect(function () { scheduleReconcile("output"); });
}

function recoverCrowdedSpaces() {
    if (workspace.desktops.length === 0) return;
    if (workspace.desktops.some(function (desktop) { return !isSpace(desktop); })) return;

    // Avoid manufacturing a replacement for an empty or in-place desktop.
    if (!workspace.stackingOrder.some(isEligible)) return;
    if (workspace.desktops.some(function (desktop) { return originalNames.has(desktop.id); })) return;
    const crowded = workspace.desktops.find(function (desktop) {
        return windowsOnDesktop(desktop.id).filter(isEligible).length > 1;
    });
    if (crowded) {
        crowded.name = TILE_PREFIX + "Recovered";
        windowsOnDesktop(crowded.id).filter(isEligible).forEach(function (window) {
            releaseOwnership(window);
            clearActiveState(window);
            setWindowDesktop(window, crowded);
        });
        log("recovered crowded orphan Space as tiled desktop");
        return;
    }
}

// Only a move we performed establishes an actual return reservation.
function adoptOwner(window, desktop) {
    const home = nearestNonSpace(desktop.id);
    owners[windowId(window)] = {
        spaceId: desktop.id,
        homeIds: home ? [home.id] : [],
        inferred: true,
        inPlace: !home
    };
}

function adoptPersistentSpaces() {
    workspace.desktops.filter(isSpace).forEach(function (desktop) {
        if (ownerForSpace(desktop.id)) return;
        const candidates = windowsOnDesktop(desktop.id).filter(function (window) {
            return isEligible(window) && isActive(window);
        });
        if (candidates.length === 1) {
            adoptOwner(candidates[0], desktop);
        }
    });
}

function createDedicatedSpace(window) {
    const id = windowId(window);
    if (owners[id] || !isEligible(window) || !isActive(window)) return;
    if (window.desktops.some(isSpace)) return;

    let homes = validDesktopIds(homeIdsFor(window));
    if (homes.length === 0) {
        const fallback = fallbackDesktop(null);
        if (!fallback) return;
        homes = [fallback.id];
    }

    const space = createDesktopAfter(homes[0], SPACE_PREFIX + (window.caption || appClass(window) || "Window"));
    if (!space) return;
    owners[id] = { spaceId: space.id, homeIds: homes, inPlace: false };
    setWindowDesktop(window, space);
    switchTo(space);
    workspace.activeWindow = window;
    log("created dedicated Space for '" + window.caption + "'");
}

function moveNewWindowsToTile(windows, dedicated) {
    if (windows.length === 0) return;
    const tile = createDesktopAfter(dedicated.id,
        TILE_PREFIX + (appClass(windows[0]) || windows[0].caption || "App"));
    if (!tile) return;

    windows.forEach(function (window) {
        releaseOwnership(window);
        clearActiveState(window);
        setWindowDesktop(window, tile);
        delete newWindows[windowId(window)];
    });
    switchTo(tile);
    workspace.activeWindow = windows[0];
    log("redirected new app from dedicated Space to tiled desktop");
}

function convertDedicatedToTile(desktop, occupants) {
    occupants.forEach(releaseOwnership);
    Object.keys(owners).forEach(function (id) {
        if (owners[id].spaceId === desktop.id) delete owners[id];
    });

    desktop.name = TILE_PREFIX + "Tiled";
    occupants.filter(isEligible).forEach(function (window) {
        clearActiveState(window);
        setWindowDesktop(window, desktop);
        delete newWindows[windowId(window)];
    });
    log("converted dedicated Space to tiled desktop");
}

function reconcileDedicatedSpaces() {
    const spaces = workspace.desktops.filter(isSpace).slice();
    spaces.forEach(function (desktop) {
        if (!desktopById(desktop.id)) return;
        const ownerEntry = ownerForSpace(desktop.id);
        let ownerWindow = ownerEntry ? windowById(ownerEntry.id) : null;
        const occupants = windowsOnDesktop(desktop.id).filter(isEligible);

        if (!ownerWindow) {
            const active = occupants.filter(isActive);
            if (active.length === 1) {
                adoptOwner(active[0], desktop);
                ownerWindow = active[0];
            } else if (active.length > 1 || occupants.length > 1) {
                convertDedicatedToTile(desktop, occupants);
                return;
            }
        }

        if (!ownerWindow) return;
        function wasBornHere(window) {
            const added = newWindows[windowId(window)];
            return !!added && added.desktops.indexOf(desktop.id) !== -1;
        }
        const foreign = occupants.filter(function (window) {
            if (windowId(window) === windowId(ownerWindow)) return false;
            return !isCompanion(window, ownerWindow);
        });
        if (foreign.length === 0) return;

        const manuallyMoved = foreign.filter(function (window) { return !wasBornHere(window); });
        if (manuallyMoved.length > 0) {
            convertDedicatedToTile(desktop, occupants);
        } else {
            moveNewWindowsToTile(foreign, desktop);
        }
    });
}

function reconcileOwners() {
    const ids = Object.keys(owners);
    ids.forEach(function (id) {
        const state = owners[id];
        const space = desktopById(state.spaceId);
        const owner = windowById(id);
        if (!space || !owner) {
            delete owners[id];
            return;
        }
        if (!isOnDesktop(owner, space.id)) {
            delete owners[id];
            return;
        }
        if (isActive(owner)) {
            const name = SPACE_PREFIX + (owner.caption || appClass(owner) || "Window");
            if (space.name !== name) space.name = name;
            return;
        }
        // Never send a restored window to an unrelated desktop if its
        // guessed destination disappeared while it was maximized.
        if (state.inPlace || (state.inferred && !validDesktopIds(state.homeIds).length)) {
            delete owners[id];
            space.name = TILE_PREFIX + (appClass(owner) || "Tiled");
            return;
        }

        let homes = validDesktopIds(state.homeIds);
        if (homes.length === 0) {
            const fallback = nearestNonSpace(space.id) || fallbackDesktop(space.id);
            if (fallback) homes = [fallback.id];
        }
        if (homes.length === 0) return;
        const destination = desktopById(homes[0]);
        windowsOnDesktop(space.id).forEach(function (window) {
            window.desktops = homes.map(desktopById).filter(Boolean);
        });
        delete owners[id];
        if (workspace.currentDesktop && workspace.currentDesktop.id === space.id) switchTo(destination);
        log("returned '" + owner.caption + "' from dedicated Space");
    });
}

function claimDedicatedInPlace(window, desktop) {
    const id = windowId(window);
    rememberUserDesktop(desktop);
    desktop.name = SPACE_PREFIX + (window.caption || appClass(window) || "Window");
    owners[id] = { spaceId: desktop.id, homeIds: [], inPlace: true };
    delete activationRequests[id];
    log("claimed occupied desktop as dedicated Space");
}

function reconcileActiveWindows() {
    workspace.stackingOrder.slice().forEach(function (window) {
        if (!isEligible(window)) return;
        const id = windowId(window);
        if (!isActive(window)) {
            delete activationRequests[id];
            return;
        }
        if (owners[id] || window.desktops.some(isSpace)) {
            delete activationRequests[id];
            return;
        }

        const current = window.desktops.length === 1 ? window.desktops[0] : null;
        const occupants = current ? windowsOnDesktop(current.id).filter(isEligible) : [];
        if (current && !isSpace(current) && !isTileDesktop(current) && occupants.length === 1) {
            claimDedicatedInPlace(window, current);
            return;
        }
        if (current && isTileDesktop(current) && occupants.length === 1 && activationRequests[id]) {
            claimDedicatedInPlace(window, current);
            return;
        }
        if (window.desktops.some(isTileDesktop) && !activationRequests[id]) {
            clearActiveState(window);
            return;
        }
        delete activationRequests[id];
        createDedicatedSpace(window);
    });
}

function claimOccupiedUserDesktops() {
    workspace.desktops.forEach(function (desktop) {
        if (isSpace(desktop) || isTileDesktop(desktop)) return;
        const occupants = windowsOnDesktop(desktop.id).filter(isEligible);
        if (occupants.length === 0) return;
        if (occupants.length === 1 && isActive(occupants[0])) {
            claimDedicatedInPlace(occupants[0], desktop);
            return;
        }
        const label = occupants.length === 1 ? appClass(occupants[0]) : "Tiled";
        rememberUserDesktop(desktop);
        desktop.name = TILE_PREFIX + (label || "Tiled");
        log("claimed occupied user desktop as tiled");
    });
}

function referencedHomeIds() {
    const referenced = {};
    for (const id in owners) {
        // An adjacent desktop guessed after reload is not a reservation.
        if (owners[id].inferred) continue;
        owners[id].homeIds.forEach(function (homeId) { referenced[homeId] = true; });
    }
    return referenced;
}

function removeDesktopSafely(desktop, destination) {
    if (!desktop || !occupiedOnce.has(desktop.id) || !destination) return false;
    const id = desktop.id;
    if (workspace.currentDesktop && workspace.currentDesktop.id === desktop.id) switchTo(destination);
    // Switching desktops can itself change membership.
    if (!desktopById(id) || workspace.desktops.length <= 1 || windowsOnDesktop(id).length) return false;
    workspace.removeDesktop(desktop);
    return !desktopById(id);
}

function cleanupManagedDesktops() {
    const referenced = referencedHomeIds();
    workspace.desktops.slice().forEach(function (desktop) {
        if (!desktopById(desktop.id)) return;
        const occupants = windowsOnDesktop(desktop.id);

        if (referenced[desktop.id] || ownerForSpace(desktop.id)) return;
        if (occupants.length) {
            const eligible = occupants.filter(isEligible);
            if (isSpace(desktop) && eligible.length) convertDedicatedToTile(desktop, eligible);
            return;
        }

        if (!occupiedOnce.has(desktop.id)) return;
        if (workspace.desktops.length === 1) {
            // Consume this transition so adding another desktop later is safe.
            occupiedOnce.delete(desktop.id);
            if (originalNames.has(desktop.id) && (isSpace(desktop) || isTileDesktop(desktop))) {
                desktop.name = originalNames.get(desktop.id);
            }
            originalNames.delete(desktop.id);
            return;
        }
        const destination = nearestNonSpace(desktop.id) || fallbackDesktop(desktop.id);
        if (removeDesktopSafely(desktop, destination)) log("removed previously occupied desktop");
    });
}

// windowRemoved, desktopsChanged and geometry updates can precede the
// corresponding workspace snapshot. Retry even if no further signal arrives.
const settleTimer = new QTimer();
settleTimer.singleShot = true;
settleTimer.interval = 400;
let retries = 0;
settleTimer.timeout.connect(function () {
    retries--;
    scheduleReconcile("settling");
});

function updateTracking() {
    originalNames.forEach(function (name, id) {
        if (!desktopById(id)) originalNames.delete(id);
    });
    occupiedOnce.forEach(function (id) {
        if (!desktopById(id)) occupiedOnce.delete(id);
    });
    workspace.stackingOrder.forEach(attach);
    Object.keys(newWindows).forEach(function (id) {
        newWindows[id].remaining--;
        if (newWindows[id].remaining <= 0) delete newWindows[id];
        else dirty = true;
    });
}

function reconcile() {
    if (applying) {
        dirty = true;
        return;
    }
    applying = true;
    dirty = false;
    try {
        workspace.stackingOrder.forEach(observeOccupancy);
        recoverCrowdedSpaces();
        adoptPersistentSpaces();
        reconcileDedicatedSpaces();
        reconcileOwners();
        reconcileActiveWindows();
        claimOccupiedUserDesktops();
        cleanupManagedDesktops();
        recoverCrowdedSpaces();
        updateTracking();
    } catch (error) {
        print("[fs2desktop] reconcile failed: " + error);
    }
    applying = false;
    if (dirty) scheduleReconcile("follow-up");
    if (retries > 0 && !settleTimer.active) settleTimer.start();
}

const reconcileTimer = new QTimer();
reconcileTimer.singleShot = true;
reconcileTimer.interval = 120;
reconcileTimer.timeout.connect(function () {
    const overviewActive = workspace.isEffectActive("overview")
        || workspace.isEffectActive("windowview");
    if (overviewActive) {
        overviewWasActive = true;
        reconcileTimer.interval = 100;
        reconcileTimer.start();
        return;
    }
    if (overviewWasActive) {
        overviewWasActive = false;
        reconcileTimer.interval = 250;
        reconcileTimer.start();
        return;
    }
    reconcileTimer.interval = 120;
    reconcile();
});

function scheduleReconcile(reason) {
    dirty = true;
    log("scheduled: " + reason);
    if (reason !== "settling" && reason !== "follow-up") retries = 3;
    if (applying || reconcileTimer.active) return;
    reconcileTimer.start();
}

// The script writes these reserved labels only for used desktops. Recover
// that history once, before adopting existing maximized windows.
workspace.desktops.forEach(function (desktop) {
    if (isTileDesktop(desktop) || isSpace(desktop)) occupiedOnce.add(desktop.id);
});
workspace.stackingOrder.forEach(observeOccupancy);
workspace.stackingOrder.forEach(attach);
workspace.windowAdded.connect(function (window) {
    observeOccupancy(window);
    const born = desktopIds(window);
    if (born.length === 0 && workspace.currentDesktop) born.push(workspace.currentDesktop.id);
    newWindows[windowId(window)] = { remaining: 2, desktops: born };
    attach(window);
    scheduleReconcile("window added");
});
workspace.windowRemoved.connect(function (window) {
    const id = windowId(window);
    delete owners[id];
    delete attached[id];
    delete newWindows[id];
    delete activationRequests[id];
    scheduleReconcile("window removed");
});

registerShortcut(
    "Toggle Fullscreen New Desktop",
    "Fullscreen active window on a new desktop",
    "Meta+F",
    function () {
        const window = workspace.activeWindow;
        if (window && isEligible(window)) window.fullScreen = !window.fullScreen;
    }
);

scheduleReconcile("startup");
log("loaded");
