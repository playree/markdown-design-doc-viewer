# Desktop app

English | [日本語](desktop.ja.md)

The preview of [Markdown Design Doc Viewer](../README.md) as a desktop app for Windows, macOS and Linux, to read design documents without VS Code. It shows a document the same way as the extension's preview: **mermaid sequence diagrams and flowcharts side by side with their step descriptions**, the arrows (or nodes) and headings highlighted together, the warnings of missing links, the table of contents, the zoom of diagrams and images, and the sticky table headers.

The app is a viewer: edit the documents in your editor, and the app shows them again each time they are saved.

## Install

On Windows, install the app from the [Microsoft Store](https://apps.microsoft.com/detail/9p9n1qj43tvr). The Store signs the app and keeps it up to date. A new version comes to the Store after Microsoft has approved it, so it can be later than the release below.

On macOS and Linux, or on Windows without the Store, download the installer of your system from the newest of the [releases of the desktop app](https://github.com/playree/markdown-design-doc-viewer/releases?q=desktop&expanded=true) (tagged `desktop-vX.Y.Z`; the ones marked Pre-release are release candidates):

| System | File |
| --- | --- |
| Windows (without the Store) | `Markdown.Design.Doc.Viewer_<version>_x64-setup.exe` (or the `.msi`) |
| macOS (Apple silicon) | `Markdown.Design.Doc.Viewer_<version>_aarch64.dmg` |
| macOS (Intel) | `Markdown.Design.Doc.Viewer_<version>_x64.dmg` |
| Linux | `.deb` (Debian, Ubuntu), `.rpm` (Fedora…) or `.AppImage` |

To change from an installer to the Store on Windows, uninstall the app first: otherwise both are installed, side by side.

The app has its own version, apart from the extension and the command line. Its changes are in [its changelog](../desktop/CHANGELOG.md).

### Warnings of unsigned apps

The installers of the releases are not signed yet, so the system warns about them the first time (not about the app of the Microsoft Store, which is signed):

- **Windows**: SmartScreen shows "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS**: the app "cannot be opened because Apple cannot check it for malicious software" (or "is damaged"). Open **System Settings** > **Privacy & Security**, and click **Open Anyway** next to the message about the app. If there is no such button, remove the quarantine flag in Terminal:

  ```sh
  xattr -dr com.apple.quarantine "/Applications/Markdown Design Doc Viewer.app"
  ```

- **Linux**: make the AppImage executable (`chmod +x Markdown*.AppImage`). The `.deb` and `.rpm` packages install WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` / `webkit2gtk4.1`), which the app needs, with the package manager.

## Usage

Open a Markdown file (`.md`, `.markdown`):

- with **File** > **Open...** (Ctrl+O, ⌘O on macOS), or the button shown when no file is open
- by dropping it on the window
- from the file manager: **Open with** > **Markdown Design Doc Viewer** in the context menu of the file in the Explorer (Windows) or the Finder (macOS), or **Open With Other Application** in the file managers of Linux
- from the command line: `markdown-design-doc-viewer docs/login.md` (on Windows, this command is for the app of the Store; with an installer, run the `markdown-design-doc-viewer.exe` in the installation folder)
- from **File** > **Open Recent**, or the list shown when no file is open

The installers and the Store add the app to the apps that open `.md` and `.markdown` files, without making it their default app. To open them with the app by a double-click, make it the default: **Open with** > **Choose another app** with **Always** (Windows), **Get Info** > **Open with** > **Change All...** (macOS), or the properties of the file (Linux). The AppImage is not added (it is not installed).

When the app is running, a file opened from the file manager or the command line opens in a new window. If a window shows that file already, it comes to the front instead; if a window shows no file, the file opens in it. **File** > **Open...**, dropping a file and the links open the file in their window. **File** > **Close** (Ctrl+W, ⌘W) closes the window, and the app ends with its last window. **File** > **Exit** (on macOS, **Quit** in the app menu) closes all the windows.

**File** > **Open Recent** and the screen shown when no file is open list the files opened recently, up to 10, the last one first (the same in all the windows, and kept for the next launch). They are the files opened with the dialog, by dropping them, from the file manager or the command line, or from this list; not those opened from the sidebar or a link. A file that is no longer found (deleted or moved) is removed from the list when it is chosen, which tells that it could not be opened. **File** > **Open Recent** > **Clear Recently Opened**, or **Clear** on the screen, empties the list.

When the file is saved, the preview is updated, keeping its scroll position. **File** > **Reload** (Ctrl+R, ⌘R) reads it again. The files of a [wireframe](wireframes.md) (its HTML and style sheets) are read from the folder of the document: after changing them, **File** > **Reload** shows them.

The app also reads [source ledgers](traceability.md#source-ledgers) from the document's folder and its subfolders. A symlink must resolve inside this folder to a file of the same format. Use **File** > **Reload** after editing a ledger.

The document is checked with the [rules of the team](team-rules.md) of the `.mdddrc.json` nearest to it: in its folder, or in a folder above it up to the root of the disk (by their real paths; a symlink must lead to a file of that name). What breaks them is shown with the other warnings at the top of the preview, except the rules whose severity is `info`. The file is read again each time the document is shown: use **File** > **Reload** after editing it.

**View** > **Sidebar** (Ctrl+B, ⌘B) shows or hides a sidebar. Its **Files** tab lists the Markdown files of a folder and of its subfolders as a tree, and its **History** tab the Git history of the document.

- Whether it is shown, and its width (drag its right edge), are kept for the next launch.
- The folder it lists:
  - It is the folder of the document opened. While the documents opened are in that folder, the folder stays the same.
  - To list another folder, use **File** > **Open Folder...** or the folder button of the sidebar, or drop the folder on the window.
- Choosing a file opens it in the window.
- When files or folders are added, deleted or renamed, the sidebar shows the change right away.
- The sidebar does not list:
  - hidden files and folders (whose name starts with `.`, such as `.git`)
  - `node_modules`
  - folders without Markdown files
- While the sidebar is shown, the diagrams and their step descriptions are shown side by side according to the width of the window less that of the sidebar.

The **History** tab compares the document with its Git history, like the extension's **Compare Design Doc with Git Revision**:

- It lists the commits that changed the document (following its renames), the latest first, with their subject, short hash, author and date.
- Choosing a commit shows the differences of the document from it in the preview: the blocks added, changed and deleted are marked with green, blue and red bands, the words changed are highlighted, and the old version of a changed diagram is shown folded below it. The bar at the bottom goes from one change to the next.
- Choosing the same commit again, or closing the bar, shows the document alone again. So does opening another document.
- The differences follow the changes of the file when it is saved.
- The history is read when the tab is shown, when another document is opened, with **File** > **Reload** and with the reload button of the tab. Git does not run until the tab is shown.
- It needs Git on the PATH. On macOS, the Git of Homebrew (`/opt/homebrew/bin/git` or `/usr/local/bin/git`) is used first; else that of the Command Line Tools, which the system offers to install if they are missing. The tab tells when Git is not found or the document is not in a Git repository.

**File** > **Compare with Another File...** compares the document with another Markdown file, such as an earlier design document, one written by AI or a revised copy, like the extension's **Compare Design Doc with Another File**:

- The differences are shown as those from a commit, with the name of the file in the bar at the bottom. They follow the changes of both files when they are saved. When the other file is removed or cannot be read, its last content is kept.
- The document is compared with one thing at a time: choosing a file ends the comparison with a commit, and the other way around. Closing the bar or opening another document shows the document alone again.
- The images and wireframes of the blocks deleted, or as they were before their change, are looked for in the folder of the document: the images with a relative path may not be shown when it is compared with a file of another folder.

Above the history, the **History** tab shows the branch of the document's repository, to switch to another branch or to pull the latest commits without a terminal:

- The list has the local branches, and in a group the branches of the remotes that have no local branch yet (such as `origin/feature`). When HEAD is detached, the list says so.
- Choosing another branch asks first, then switches the repository to it (`git switch`). Choosing a branch of a remote creates a local branch that tracks it (`git switch --track`). The document, the **Files** tab and the history then show the files of that branch, and the document is no longer compared with a commit or another file. When the document is not in that branch, the preview says so, also when the branch is switched elsewhere (in a terminal or another window); switching back shows it again.
- The pull button pulls the branch at once, only when it can be fast-forwarded (`git pull --ff-only`), and tells whether it pulled commits or was already up to date. A comparison with a commit or another file goes on.
- When Git fails, a dialog tells why, and the repository stays as it was: for example when the changes not committed would be overwritten, when the branch has commits of its own that the remote does not have (diverged), or when it has no upstream branch.
- Git does not ask for a user name, a password or a passphrase in a terminal. Pulling from a remote that needs them works with a credential helper (whose sign-in window may open, such as that of Git Credential Manager) or an ssh agent; otherwise it fails. A pull that takes more than two minutes is stopped.
- The branches are read with the history: to list a branch created elsewhere, use the reload button. When the document came back after it was missing (the branch switched back elsewhere), **File** > **Reload** shows it.

**View** > **Design Docs** (Ctrl+Shift+D, ⌘⇧D) shows, in place of the document, the list of the design documents (`type: design_doc` in their front matter) of the folder of the sidebar and of its subfolders, like the extension's **Show Design Docs**:

- It is a table for each folder of their title, file name, `version`, `product`, `status` and `updated`. The search box filters them (by title, file name or metadata), and clicking a column header sorts them by that column.
- Clicking a title opens the document. To come back to the list, use the menu again.
- If no folder is listed yet, the app asks for one.
- The files the sidebar does not list are not listed either.
- The list is read again when files are added, deleted or renamed while the sidebar is shown, and with **File** > **Reload**. The changes of the contents of the files (such as a new `status`) are shown with **File** > **Reload**.

Links:

- `#heading` scrolls to the heading.
- A link to another Markdown file opens it in the window, at the heading of its `#fragment`.
- `http:`, `https:` and `mailto:` links open in the default browser or mail app.
- Other files open with their default app if they are images, PDF, text, CSV, JSON, YAML or Office files. The others (programs, scripts…) are shown in their folder instead of being run.

Images are looked up from the folder of the document, also with a leading `/` (there is no workspace folder as in VS Code).

**File** > **Export as HTML...** saves the document to a single HTML file, chosen in a dialog. It is the same HTML as the extension's **Export Design Doc as HTML**: the diagrams are drawn in the light theme, and the side-by-side layout and the arrow ⇔ heading highlighting work in the browser. The images in the folder of the document (or below it) are embedded in the file; the others are linked with a path relative to it. The Markdown links to other design documents (`[Order](order.md#register-order)`) lead to the HTML files they would be exported to by default (next to them, with `.html` instead of `.md`), the other Markdown links to local files lead to them from the HTML file, and an exported file opened at a heading (`order.html#register-order`) scrolls to it. While the document is compared with a commit in the **History** tab or with another file, its differences are exported too, marked as in the window, with a bar to go from one change to the next and to hide or show them. Once saved, **Open in Browser** shows it. **File** > **Export as HTML without Details...** saves it without the ranges of the detailed design (see [Folding the detailed design](detailed-design.md)), for a file of the basic design only, and without the differences.

**View** > **Show Details** opens the ranges of the detailed design (`<!-- detail -->`, see [Folding the detailed design](detailed-design.md)), or folds them into bars again.

**View** > **Theme** shows the preview in the colors of the system (light or dark, following its changes), or always light or dark. The menus and texts are in Japanese when the language of the system is Japanese, else in English.

**View** > **Settings...** (Ctrl+,; on macOS **Markdown Design Doc Viewer** > **Settings...**, ⌘,) opens the settings, the same as those of the extension (`mdDesignDoc.*`, at the same defaults). A change applies at once, to all the windows, and is kept for the next launch. **Restore Defaults** sets them all back.

| Setting | Default | Extension setting |
| --- | --- | --- |
| Theme | Follow the System | `theme` (also **View** > **Theme**) |
| Diagram Look | neo | `diagramLook` |
| Side-by-Side Width (px) | 1000 | `splitMinWidth` |
| Arrow Label Width | 40 | `messageWrapWidth` |
| Table of Contents | on | `toc` |
| Heading Numbers | on | `headingNumbers` |
| Front Matter | on | `frontMatter` |
| Limit Text Width | on | `limitContentWidth` |
| Sticky Table Headers | on | `stickyTableHeader` |
| Highlight Table Trees | on | `tableTreeHighlight` |
| Show Details | off | `showDetails` (also **View** > **Show Details**) |

They also apply to **File** > **Export as HTML...**, except the theme (an exported file is always light).

Compared with the extension, the app does not follow an editor (no scroll sync or double-click to jump to a line), and has no `syncEditor` or `diagnostics` setting. To export many documents at once, use the [command line](cli.md).

## Development

The app is in [desktop/](../desktop/): the webview of the extension (webview/main.ts) with a host in TypeScript in place of the extension host, and a thin [Tauri 2](https://tauri.app/) app in Rust ([desktop/src-tauri/](../desktop/src-tauri/)) that reads the files, watches them, and opens the links.

It needs, besides Node.js and pnpm:

- [Rust](https://rustup.rs/) (stable)
- Windows: Visual Studio Build Tools with "Desktop development with C++", and WebView2 (included in Windows 10 and 11)
- macOS: the Xcode Command Line Tools (`xcode-select --install`)
- Linux (Debian, Ubuntu): `sudo apt install build-essential file libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev patchelf`

```sh
pnpm install
pnpm desktop:dev -- -- /absolute/path/to/doc.md   # builds and starts the app, optionally with a file (an absolute path: the app runs in desktop/src-tauri)
pnpm desktop:bundle                               # the installers, in desktop/src-tauri/target/release/bundle/
```

`pnpm desktop:build` builds only the web part (desktop/dist/); both commands above run it first. After changing the Rust dependencies (Cargo.lock), run `pnpm desktop:licenses` to write their licenses to desktop/src-tauri/ThirdPartyLicenses.txt, which the installers include (it needs [cargo-about](https://github.com/EmbarkStudios/cargo-about): `cargo install cargo-about --version 0.9.2 --locked --features cli`, the version CI checks the file with). The app has to be tried on a machine with a display. In CI, the build on Windows, macOS and Linux takes a while, so it runs only when started by hand ([desktop.yml](../.github/workflows/desktop.yml), for all of them or one): run it for changes of desktop/src-tauri, of the Tauri settings or of the dependencies, and before a release.

### Package for the Microsoft Store

`pnpm desktop:msix` packs the app built by `pnpm desktop:bundle` in an MSIX package for the Microsoft Store, in .work/msix/. It needs Windows and the Windows SDK (makeappx and makepri). The Store takes only versions `X.Y.Z` from 1.0.0: for a pre-release, add `--version` with such a version to try it. The package is not signed (the Store signs it), so it cannot be installed. To try the app as it runs from the Store, turn on Developer Mode in the settings of Windows, uninstall the app if one of its installers installed it, and register the folder of the package:

```powershell
pnpm desktop:bundle
pnpm desktop:msix
Add-AppxPackage -Register .work\msix\layout\AppxManifest.xml
Get-AppxPackage *MarkdownDesignDocViewer* | Remove-AppxPackage   # when done, before packing again
```
