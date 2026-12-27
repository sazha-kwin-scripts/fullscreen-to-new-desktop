# Fullscreen to New Desktop

A KWin script for Plasma 6 that moves fullscreen and maximized windows to temporary virtual desktops.

## Automatic desktop cleanup

New empty desktops stay available until you open or move a window onto them.
Once the last window closes or moves away, the script removes the empty desktop,
including one you created manually. For example, opening and then closing a
single Konsole window on a new desktop removes that desktop.

Minimized windows still count. The script keeps the last desktop and reserves
the original desktop while a fullscreen window needs it for its return.
Cleanup can take a moment while KWin finishes updating its window list.

At startup, existing windows and the reserved desktop name prefixes `▦ ` and
`⛶ ` mark a desktop as previously used. Avoid those prefixes when naming a
new empty desktop. After a reload, a neighboring desktop is only a possible
return destination. If it disappears, the window restores on its own desktop.

## Install

Run this command as your regular user to install the script from its local directory. No `sudo` is needed.

```bash
kpackagetool6 -t KWin/Script -i "$HOME/Documents/Personal/kwin_scripts/fullscreen-to-new-desktop"
```

Open **System Settings → KWin Scripts**, enable **Fullscreen to New Desktop**, and click **Apply**.

## Update

1. In **System Settings → KWin Scripts**, disable **Fullscreen to New Desktop** and click **Apply**.
2. Run the update command as your regular user with the latest files in the local directory.

   ```bash
   kpackagetool6 -t KWin/Script -u "$HOME/Documents/Personal/kwin_scripts/fullscreen-to-new-desktop"
   ```

3. Return to **KWin Scripts**, enable **Fullscreen to New Desktop** again, and click **Apply**.

## Tests

Run `node tests/cleanup.js` from the repository root. The tests simulate KWin
signals and timers without changing your Plasma session.
