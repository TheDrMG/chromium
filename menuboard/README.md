# Menu Board

Shows your menu, daily specials and announcements on a TV. You edit it from a phone or computer on the same Wi-Fi. There is no account or subscription, and your menu stays on your TV.

## Install on a Google TV or Android TV

Needs Android 6 or newer.

1. On the TV, install **Downloader** (by AFTVnews) from the Google Play Store.
2. In Downloader, open this address:

   ```
   https://raw.githubusercontent.com/TheDrMG/chromium/claude/intelligent-newton-w933k5/menuboard/dist/menuboard.apk
   ```

3. The TV asks for permission to install unknown apps. Allow it for Downloader, then choose Install.
4. Open **Menu Board**. Scan the code on the TV with your phone and enter the PIN shown under it.

Press OK on the remote to show the code and PIN again. Left and right change boards.

## Use another smart TV (Samsung, LG, Fire TV and so on)

The menu needs one device to run it. That can be a Google TV with the app, or a computer.

On a computer, install Java 8 or newer, download `dist/menuboard.jar`, and run:

```
java -jar menuboard.jar
```

It prints the address and PIN. Open the `/tv` address in the smart TV's web browser. The computer has to stay on.

To show the same menu on more TVs, open that `/tv` address on each of them.

## Good to know

- Put the TV on Wi-Fi that your phone can also reach. Many guest networks stop devices from seeing each other.
- If the address changes after a router restart, press OK on the remote for the new one. Reserving an address for the TV in your router prevents this.
- After a power cut, open the app again on the TV.
- Settings has a backup button. Save a backup before you uninstall the app, because uninstalling deletes the menu.
- Traffic on your own network is not encrypted, so don't reuse an important PIN. Do not open the app's port to the internet.

## For developers

| Folder | What it holds |
| --- | --- |
| `core/` | The web server and storage, in plain Java |
| `web/` | The TV display (`tv.*`, ES5 for old TV browsers) and the editor (`edit.*`) |
| `android/`, `desktop/` | Thin wrappers around `core` |

Build with `./build.sh` and test the schedule rules with `node --test tests/*.test.js`.

`build.sh` creates `signing.p12` the first time. Keep it: Android only installs an update over the old app when the same key signed both.

Font licenses are in `licenses/`. `web/qrcode.js` is by Kazuhiko Arase (MIT).
