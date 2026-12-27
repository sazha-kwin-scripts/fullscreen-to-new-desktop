# Fullscreen to New Desktop

A KWin script for Plasma 6 that moves fullscreen and maximized windows to temporary virtual desktops.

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
