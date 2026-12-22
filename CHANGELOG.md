# Changelog

All notable changes to `@simular-ai/simulang-js` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A pre-action verifier, off by default. `enableVerifier({ task })` has a model check every action that changes something (clicks, keys, text, app launches, file changes, the clipboard) against the task and what is on screen before it runs. One that doesn't fit throws `ActionBlockedError`, and later actions are refused. `mode: 'shadow'` only warns. The model and the threshold are options. `withIntent()` says what actions are for, `withoutVerifier()` runs some unchecked, and `scoreAction()` with `scripts/eval-verifier.mjs` measures a model of your own. `SIMULANG_VERIFIER`, `SIMULANG_VERIFIER_TASK`, `SIMULANG_VERIFIER_MODEL` and `SIMULANG_VERIFIER_THRESHOLD` turn it on without a change to the script.
- `AskModel.askYesNo()` returns how likely the model holds "no" to be, from its log-probabilities. `AskModel.logprobsAliases()` lists the models that return them.
- The LLMs `openrouter_qwen3_8_27b` and `openrouter_qwen3_6_35b_a3b`. Provider files take `logprobs`, `verifier_threshold` and `body_extras` per LLM.

## [19.0.0] - 2026-12-15

### Changed

- **Breaking:** On Windows, an `Instance` is one running copy of an app. Two launches of an app that runs once per launch, such as Character Map, are two instances, and `windows()`, `isFocused()`, `close()`, `kill()`, `pid` and `isRunning()` stay within the copy. They used to cover every process of the app's executable, so `close()` of one copy closed the other too. A packaged (Store) app is still one instance for all its processes. `app.runningInstance()` and `machine.foregroundApp()` return the copy that owns the topmost or the foreground window.
- **Breaking:** `instance.show()` shows the app and leaves the focus where it is, on macOS and Windows as on Linux; `instance.focus()` brings it to the front. On macOS `show()` also un-minimizes the app's windows and returns once one is on screen. It used to activate the app on macOS and Windows, and on macOS took a second and left minimized windows in the Dock.
- On Windows, `app.open()` returns once it knows which copy of the app took the launch, also without `waitForLoadComplete`. That adds about 0.2 to 0.4 s for an app that already runs, and for a new copy lasts until its window shows, at most five seconds without the wait.
- On macOS, `window.focus()` and `instance.focus()` bring the app to the front themselves and return once the app says it is active, for `window.focus()` with the window as its focused one, in 10 to 40 ms. They used to ask the system for the activation, which took a second and was not always granted: `window.focus()` could return `true` with the app still in the background, and `instance.focus()` returned `false` for a child process of the caller. `instance.isFocused()` is `true` only once the app itself says it is active.
- On Windows, `window.focus()`, `minimize()`, `maximize()` and `normal()`, `instance.focus()` and `app.open()` throw after five seconds when the window's app does not answer, as `window.screenshot()` did: `the app of window … does not answer`. They used to wait until it answered, 42 s for a suspended Notepad.
- `window.close()` of a window that is already gone succeeds and logs a warning. It used to throw on macOS and Windows.
- On macOS, background input keeps its state per window, whichever `Window` handle sends it: held keys and modifiers, pressed buttons, click counts and the background pointer. That state is kept apart from the foreground, the user's own input and other windows, so a background scroll no longer takes the modifiers the user holds, and a background move is a drag only while a button is held in that window. Each handle used to keep its own state, so a Shift pressed through one handle was not held for a key sent through another, and a handle that had sent background input blocked for a second when it was garbage-collected.
- On macOS, a left button pressed with `window.backgroundButton()` stays down until it is released through any handle of the window or `releaseInput()` is called; nothing releases it when the process exits. Until then the window takes itself for the active one. It used to be released when its handle was garbage-collected.
- On macOS, `window.backgroundButton()` and `window.backgroundScroll()` in a window whose background pointer was never moved act where the cursor is, when the cursor is over the window. They used to throw.
- `releaseInput()` also lets go of keys held in background windows, in those windows. On macOS and Windows it waits only for what is left of a second since the last input. It used to wait a full second.

### Fixed

- On macOS, at the end of background input the front stays with an app the user switched to meanwhile. It used to go back to the app that was in front before.
- On macOS, `app.open()` with `FocusPolicy.DoNotSteal` leaves the focus where it is when Finder is the only other app running. macOS brought the launched app to the front then. Such a launch of an app that was not running now returns once the app has finished launching, also when `waitForLoadComplete` is false.
- On macOS, when an app opened with `Visibility.Hidden` activates itself, `app.open()` gives the focus back to the app that had it. That took about two seconds and failed for some apps.
- On macOS, `window.id` keeps the window's id after the window is gone. It used to become `null`.
- On macOS, `node.name` and the `name` of the nodes that `AccessibilityTree.snapshot()`, `find()` and `findByDescription()` return are the node's computed accessible name, as on Windows and Linux: the text of a static text, the label of a Chromium control, the text of an AppKit control's label element, the role name of a window button, the placeholder of a text field. They used to be the title only, which is empty for all of these. `AccessibilityTree.snapshot()` takes about 10% longer for it.
- On macOS, a static text and a list item's bullet or number are named by their text in `AccessibilitySnapshot` and `node.snapshot()`, and a list marker is a `text` node, as on Windows and Linux. They printed as `- text` without the text, and the marker as a nameless `generic`.
- On Windows, `find`, `scoredSearch` and the snapshots read every element without a runtime id wherever the tree lists it. Since 17.0.0 a snapshot of LibreOffice Calc took 3 to 9 s instead of 65 ms and left out 54 of its 198 nodes, among them its scroll bars and the Name Box.
- On Linux under a compositor, `window.boundingBox()` of an app that draws its own frame (GTK apps, Firefox, Chrome) leaves out the shadow and resize border the app draws around it, 10 to 32 px a side. `window.screenshot()`, `window.screen()`, `machine.windowAtPoint()`, `machine.nodeAtPoint()` and window-relative input follow. They used to include them.
- On Linux, a `Window` kept after its window is gone no longer reaches a new window that got the same X id: its calls throw, and `close()` succeeds. They used to read or act on that window, often another app's.
- On Linux, `machine.windows()` leaves out a window that is gone and a new window the window manager does not manage yet. Until the window manager caught up, it could list them.
- On Linux, `window.focus()` leaves the focus with the window. It used to make the window lose the focus and get it back, so the app closed its menus and popups.
- On Linux, `node.activate()` follows links and presses menu buttons, combo boxes, switches and tabs in Chrome and Firefox, `node.toggle()` toggles their checkboxes, and `node.select()` and `node.expandCollapse()` work on more of their controls. They used to fail: the browsers name these actions by what they do (`jump`, `open`, `check`, …). A node that lists no actions yet is read again for up to 250 ms, also by `node.supportedActions()`.
- On Linux, the parent of an application's node is the desktop root, also for GTK 4.22 apps, which report none. `node.ancestors()` and `lowestCommonAncestor` ended one level early for them.
- `app.open()` starts Chrome with `--disable-backgrounding-occluded-windows`, so a page that loads while other windows cover Chrome reaches its accessibility tree. It used to show up only once the window was uncovered.

## [18.0.0] - 2026-12-02

### Added

- `Provider` is the backend models send requests through. Get one with `Provider.byName(name)`, `Provider.all()` or `model.provider`. All models of a provider share its credentials.
- `provider.setCredentials(new Credentials(token, expiresAtMs, headers))` sets a provider's credentials at any time. If the provider has an `auth_check_url`, they are checked there first.
- `provider.onInvalidCredentials(fn)` runs `fn` when the credentials are missing, expired or rejected. `fn` calls `setCredentials`, and the request is sent again once. `fn` must be synchronous.
- `provider.checkCredentials()` checks the credentials again, e.g. before a long run.
- Without `setCredentials`, a provider reads the environment variable `<NAME>_API_KEY`, then `~/.simulang/credentials/<name>.json`. `SIMULANG_CREDENTIALS_DIR` changes that directory.
- `window.modalDialog()` is the modal dialog a window shows, or `null`. While it is up, input goes to the dialog, so it is the window to act on. It is the enabled window a disabled window owns on Windows, the sheet of the window on macOS, and the modal window that is transient for it on Linux.
- `screenshot.pointer` is where the mouse pointer was when the screenshot was taken, as a pixel of the image, also when the image does not show it. It follows a later `shrink`, and is negative or past the image's size when the pointer was outside the captured region. `null` on Android.

### Changed

- **Breaking:** `checkAuth()` is removed from the models. Use `model.provider.checkCredentials()`.
- **Breaking:** provider files no longer have an `auth` field. It is ignored with a warning. The bundled providers read the same credentials as before.
- **Breaking:** `window.title` and `accessibilityTree.windowTitle` throw once the window is gone. They used to be `""`, as for a window without a title.
- On Linux, `instance.close()` asks the app's windows to close, as their close buttons do, so the app can save its work or ask about it. It used to send SIGTERM and return at once.
- `instance.close()` and `instance.kill()` return once the app has ended, and throw if it still runs: `close()` after five seconds (ten on Linux), `kill()` after five. They used to return at once on macOS, Windows and Android. On Windows, `close()` succeeds once no window of the app is left, so `isRunning()` can stay `true` for an app that keeps a process without a window, such as File Explorer's shell.
- `instance.close()` and `window.close()` throw at once when a window shows a modal dialog that came up after the request, such as one asking to save changes: `window "<title>" shows a dialog instead of closing`. `window.modalDialog()` returns the dialog. On macOS the sheets are read every two seconds; Android has no dialog check.
- `window.close()` returns once the window is gone, and throws if it is still there after five seconds. It used to return at once.
- On Linux, `window.focus()` returns once the window, or its modal dialog, is active and no other client holds the keyboard, and is `false` if that does not happen within a second. It first shows a hidden or minimized window, and throws for a window that is gone. It used to return `true` at once, so keys sent right after could reach the window that had the focus.
- On Linux, `instance.hide()` and `instance.show()` return once the window manager has minimized or restored the windows, about 200 ms each.
- On Linux, `node.setFocus()` throws when the node refuses the focus. A GTK 3 window frame, label or menu bar always does, so it never brought the window forward; use `window.focus()` for that.
- On macOS, a screenshot asks the screen capture service once more when it does not answer within ten seconds, so a call without an answer now throws after 20 seconds.
- On Linux, when the app is already running, the process `app.open()` starts hands the open off to the running app and exits. `open()` waits for that, up to five seconds, also when `waitForLoadComplete` is false.

### Fixed

- On Windows, `machine.focusedWindow()` returns `null` while the desktop or the taskbar is active. It used to return them.
- On Windows, `window.screenshot()` without Windows.Graphics.Capture reads the window. It used to crop the screen, so covering windows showed in it.
- On Linux, `app.open()` of a program that does not exist throws every time. Now and then it returned as if the program had started.
- On Linux, an app that did not answer once is read again as soon as it answers. Every call to it used to fail for ten seconds.
- On Linux, the instance of a Flatpak app, a snap or Chrome sees every process of the app, and the accessibility tree of a Flatpak app is found. `close()` on a Flatpak app used to leave it running, and `instance.root()` found no tree.
- On Linux, `app.runningInstance()` finds an app that has no window, such as one in the tray.
- On Windows, `window.focus()` gives the foreground to the modal dialog of a window that shows one. Keys used to go to the window, which takes no input then.
- On Windows, `window.screenshot()` of a window that shows a modal dialog includes the dialog, also where it reaches past the window. It used to leave the dialog out.
- On Windows, `window.screenshot()` captures a window without a taskbar button, such as a dialog. It used to throw.
- On macOS, `app.open()` with `FocusPolicy.Steal`, `Visibility.Show` and the wait returns once the app has a focused window, and `window.focus()` once the window is the app's focused window. They used to return once the app was active, so `machine.focusedWindow()` right after could be `null` under load.
- On macOS, `app.open()` right after the app quit tries the launch again, as it was meant to. It used to fail now and then with "a miscellaneous error occurred (NSCocoaErrorDomain 256)". The error of a failed launch now also names the LaunchServices error under it.

## [17.0.0] - 2026-11-17

### Added

- `machine.focusedNode()` is the accessibility node that has keyboard focus, the one typed text goes to, or `null` when nothing has focus. On Linux it throws when the app of the active window exposes no accessibility tree.
- `node.equals(other)` tells whether two `AccessibilityNode` handles stand for the same node of the tree, however each was reached. `===` compares the objects, and every read returns a new one.

### Changed

- **Breaking:** `canSee()`, `canUseAccessibility()` and `canControl()` return `{ kind, reason } | null` instead of `string | null`. `kind` says what stands in the way (`'permission'`, `'restart-needed'`, `'display-asleep'`, `'no-display'`, `'service-session'`, `'session-disconnected'`, `'other-desktop'`, `'wayland'`, `'display-unreachable'`, `'accessibility-bus-unreachable'`), so callers no longer match on the text; `reason` is the sentence the functions returned before. Where a caller read `canSee() === null` as "Screen Recording is on", it now reads `canSee()?.kind !== 'permission'`.
- **Breaking:** `machine.focusedRoot()` returns `null` when no application has focus, instead of throwing. `machine.snapshot()`, which needs an application, still throws then.
- **Breaking:** `machine.nodeAtPoint()` and `machine.windowAtPoint()` throw for a point outside every screen. Before, each OS answered in its own way: for a node, Windows gave the desktop element, Linux `null`, and macOS threw an `AXError`.
- On macOS, `machine.focusedWindow()` throws when the lookup of the frontmost app fails, instead of returning `null` as if no window had focus. `null` is left for "no app is active".
- On macOS, `window.node()` throws for a window that is closed or whose app has exited or does not answer, instead of returning a node that reads as an empty tree. The error says which of the three it is.
- The error of an accessibility call starts with what went wrong, in the same words on every OS: `the node is gone`, `the app is gone`, `the app does not answer` or `the node does not support this`. The OS's own error follows, e.g. `the node is gone: AX attribute 'AXTitle': AXError::InvalidUIElement (-25202)`.
- On macOS, processes started from the same executable outside an app bundle, such as several `node` scripts, take turns at the screen: a screenshot waits up to 10 seconds for another process's capture to end, then throws naming that process. Before, two such processes kept disconnecting each other and no screenshot of either completed. The processes of an app bundle, such as an Electron app, are unaffected.
- On Windows, snapshots show the automation ids of the title bar and its buttons for windows whose app does not provide its own.
- On macOS, snapshots keep an unnamed group that carries a description (a tooltip), as on Windows; before, the group was collapsed away together with its text.
- `find`, `findByDescription`, `scoredSearch`, `AXSnapshot` and the `snapshot()` of a node, a window and the machine read each node once: a node the tree lists again is left out where it repeats. Chromium lists the cells of a table under its rows and again under its columns, so they now show under the rows only. `AccessibilityTree.snapshot()` walks the tree on its own and is unchanged.

### Fixed

- On macOS, `canSee()` and `canControl()` said "No display is attached" while every display slept. They now return a `'display-asleep'` error. Both still say no then: macOS has no screen to capture while the display sleeps, and windows have no frame.
- On Windows with a display scaled above 100%, coordinates were logical pixels in a host that is not DPI aware, such as plain `node.exe`, while screenshots are physical: bounding boxes and screenshots disagreed, screenshots showed only part of the screen, and the mouse landed in the wrong place. Every call that reads or takes coordinates now runs DPI aware on its own thread, so they are physical pixels in every host. The host process's own DPI awareness is left alone.
- On Windows, a call into an app that does not answer times out instead of waiting for it.
- On Windows, the error of a UI Automation call that returned no object says so instead of "The operation completed successfully", and the error of an action on an element that lacks the pattern for it says whether the element was removed.
- While a Mac's screen is locked, an application stands in for each of its windows and lists itself among its own children. `find`, `scoredSearch` and the `snapshot()` of a node, a window and the machine followed that 1024 levels deep, which took about a minute for a small app; they now read the application once.
- `node.ancestors()`, `isAncestorOf`, `isDescendantOf` and `lowestCommonAncestor` throw for an app that reports a parent cycle (a chain more than 1024 levels deep) instead of running forever.
- On macOS, a window frame that does not fit a bounding box throws an error that names the edge and the values, and a frame with a `NaN` edge throws instead of reading as 0.
- On macOS, a text range whose end overflows throws instead of crashing or wrapping around.
- `AccessibilityTree.snapshot()` no longer crashes the process on a tree that does not end, such as an application's on a Mac with a locked screen, which contains itself. It followed the loop until the stack overflowed, and the process died with SIGSEGV, which no `try`/`catch` stops. It now leaves out a node below itself, stops at 20,000 nodes and does not read below 1024 levels; when it stops it logs an error and returns what it read until then.

## [16.0.0] - 2026-11-11

### Added

- `machine.osVersion()` is the version of the OS the machine runs, as `{ major, minor, patch }`: the product version on macOS (15.1.0), `major.minor.build` on Windows (10.0.26100; builds from 22000 on are Windows 11), the kernel version on Linux, and the release on Android (14.0.0, not the API level).
- `node.checked` tells whether a check box, radio button, switch or check menu item is checked, or a toggle button is pressed: `true`, `false`, `'mixed'`, or `null` for a node that cannot be checked.
- `image.shrinkToArea(maxArea)` and `screenshot.shrinkToArea(maxArea)` scale an image down to a pixel budget instead of a box, so portrait and landscape images of the same area come out at the same size.

### Changed

- Snapshots show the checked state as Playwright does: `[checked]` or `[checked=mixed]` on check boxes, radio buttons, switches and check menu items, and `[pressed]` or `[pressed=mixed]` on toggle buttons.
- Model and Appium requests are sent again, up to three times, when the connection could not be made or the answer is 429, 502, 503 or 504. They wait 0.5, 1 and 2 s, or what `Retry-After` asks for up to 30 s. A rate-limited provider used to fail the call on its first 429.
- On Linux, screenshots go through a MIT-SHM shared-memory segment when the X server is on a Unix socket, and fall back to the old path elsewhere.

### Fixed

- `machine.foregroundApp()` on macOS returns the active app. It used to panic.
- On macOS, an app that replaced its own process under the same pid can be read again. Every accessibility request to it used to fail with "cannot complete".
- On macOS, accessibility reads no longer retry an element that answers with a generic failure. The file icons of the save panel do on every attempt, and with the retries' sleeps a snapshot of it took 14 s.
- On macOS, `app.open` with `Visibility.Hidden` keeps an app hidden that shows itself while launching, such as Chrome.
- On macOS, `window.minimize()` of a full-screen window waits until the window has left full screen. The window used to be restored right after.

## [15.0.1] - 2026-11-05

## [15.0.0] - 2026-11-05

## [15.0.0-rc3] - 2026-11-05

### Changed

- `machine.screenshotCropped` and `machine.screenshot` no longer refuse a capture over 10,000 wide or tall; a wide desktop of several displays, such as two 5K monitors side by side on Windows, is captured now. What is refused is a capture too large to allocate.

## [15.0.0-rc2] - 2026-11-04

### Added

- `machine.screenshot(hideCursor)` captures the whole desktop as one image: the smallest rectangle that holds every display, transparent black where the arrangement leaves a gap, and with one display the same capture as `screen.screenshot(hideCursor)`. Points in it map back to global desktop coordinates as with any capture. A grounder or an observer that should see every display no longer has to take the union of the screens' boxes itself and pass it to `screenshotCropped`.

## [15.0.0-rc1] - 2026-11-04

### Added

- `canSee()`, `canUseAccessibility()`, and `canControl()` tell, before a run, whether this process can see the screen, use other apps' accessibility trees (read them and act on their elements), and control other apps with the mouse, the keyboard, and element actions. Each returns `null`, or a reason that names what stands in the way and, where there is one, the fix. None of them opens a permission prompt. On macOS they read the Screen Recording and Accessibility permissions. On Windows they catch a process in session 0, a disconnected Remote Desktop session, and a locked session or UAC screen; on Linux, an unreachable X display, a Wayland session, and an unreachable AT-SPI bus. On every OS, a machine with no display attached can neither see nor control.

- `window.id` is the platform's own id of a window (`CGWindowID`, the lower 32 bits of the `HWND`, the X11 window id, the Android task id), or `null`, and `window(machine, id)` finds the live window with it again, or returns `null` once none has it.
- `screen.id` is what a `Screen` handle was opened with: its index, or a monitor's unique id. `screen.index()` and `screen.uniqueId()` answer for the display it names now; the unique id follows one physical monitor whatever port it is plugged into, from its EDID, e.g. `DELA0B1-CN0F1234`, with every monitor of a mirror or clone group getting its own. `screen(machine, id)` opens a display by either kind of id, or returns `null` when none has it.
- `screen.equals(other)` and `String(screen)` compare and print handles by the id they were opened with.
- `app.runningInstance()` is the running copy of an app, or `null`, without launching or changing it.

### Removed

- `hasScreenCapturePermission()`. It only answered for macOS and was `true` everywhere else. Use `canSee()` instead, which also catches what stops screenshots on Windows and Linux.

### Changed

- `machine.mainScreen()` is `machine.primaryScreen()`, named like the Rust API: the display the OS calls primary.
- Screenshots fail with the reason `canSee()` gives when it finds something in the way, instead of returning a black or wrong picture (a locked or disconnected Windows session, a Wayland session, no display). On macOS, errors from a disabled accessibility API say where to turn Accessibility on.
- On Windows, `canControl()` logs a warning, once per process, for what will stand in the way of some runs without being a refusal: UAC prompts that open on the secure desktop, which no process can see or control, and apps running as administrator, which refuse input from a process that is neither elevated nor has UIAccess.
- `machine.screens()` lists displays in the same order on every platform: the display the OS calls primary first, the rest by their top-left corner, left to right and then top to bottom. Displays mirrored onto one another are one entry.
- `window.boundingBox()` on Windows and Linux is the window as drawn on screen: with its title bar and frame, without shadows or invisible resize borders, the same area `window.screenshot()` captures and the origin window-local input counts from. It used to be whatever the app reported on Windows and the bare client area on Linux. On Linux, an app that draws its own title bar keeps its own box.
- `machine.windows()` and `instance.windows()` hold every window a person can bring on screen: shown, minimized or covered, and on Windows and Linux on any virtual desktop; macOS lists the current Space. They leave out the desktop, taskbars and docks, and on Windows also cloaked windows the user can't see and click-through windows that are never activated. On macOS, windows of processes that aren't registered apps, such as floating tool windows, are listed too.
- `window.screenshot()` on macOS throws when the window's id can't be read, after asking once more. It used to capture the window's region of the display instead, which includes whatever covers the window.

### Fixed

- On macOS, `instance.isFocused()`, `isRunning()` and the other app state reads answer for the moment of the call. They used to come from a snapshot AppKit refreshes only while a main run loop runs, which Node never does.
- On macOS, `app.open` with `waitForLoadComplete` also waits, for up to two seconds, until Accessibility lists the app's window, so `instance.windows()` and the accessibility tree aren't empty right after it returns.
- `instance.focus()` and `window.focus()` on macOS return only once the app is active, within a second, and `false` when it isn't. `app.open` with `Steal` waits the same way. They used to return while the activation was still queued.
- `app.open` with `Visibility.Hidden` on macOS returns only once the app is hidden, and hides an already-running app without reopening it, which used to bring a minimized window back.
- On macOS, `app.open` skips Chrome's first-run screens, as on Linux, and retries a launch that fails with LaunchServices' unknown error (-10810) right after the app quit, for up to a second.
- On Windows, `app.open` of an already-running app restores its minimized window and, with `FocusPolicy.Steal`, focuses it. Single-instance apps such as Notepad hand a second launch to the running copy, whose window used to stay in the taskbar.
- On Windows, `window.focus()` and `instance.focus()` get past the foreground lock, which refuses focus to a process that didn't receive the last input and only flashes the taskbar button.
- On Linux, `window.boundingBox()` of a window the window manager draws no frame around, such as Chrome under Metacity, is the window itself instead of an error.

## [14.1.0-rc1] - 2026-10-28

### Added

- `AccessibilityNode.shortcut` is the keyboard shortcut that activates the element, or `null`. Printed snapshots show the same text in brackets. Snapshot nodes from an accessibility tree expose it too.
- `releaseInput()` releases keys this process is holding and drops its input connection. The next key or mouse call connects again.
- `Key` gains Linux-only members for keys the desktop can simulate: `Copy`, `Cut`, `Paste`, `ZoomIn`, `ZoomOut`, `MediaPlay`, `MediaPause`, `MediaRecord`, document keys (`Close`, `New`, `Open`, `Save`, `SpellCheck`, `MailForward`, `MailReply`, `MailSend`), launcher keys (`LaunchCalculator`, `LaunchCalendar`, `LaunchMusicPlayer`, `LaunchMyComputer`, `LaunchPhone`, `LaunchScreenSaver`, `LaunchSpreadsheet`, `LaunchWebBrowser`, `LaunchWebCam`, `LaunchWordProcessor`, `LaunchApp3`–`LaunchApp16`), IME group keys (`AllCandidates`, `Compose`, `PreviousCandidate`, `SingleCandidate`, `GroupFirst`, `GroupLast`, `GroupNext`, `GroupPrevious`, `HiraganaKatakana`, `ZenkakuHankaku`), and `AltGraph`, `Hyper`, `LogOff`, `Hibernate`, `WakeUp`.

### Changed

- On Linux, `App.open` starts each app in its own systemd user scope. `Instance.close` and `kill` reach the app's whole process tree, `isRunning`, `pid` and `windows` see all of its processes, and a host running as a systemd service can restart without taking its apps down. Set `SIMULANG_APP_SCOPE=off` to launch without a scope.
- On Linux, `Instance.isAccessible()` is true when one of the app's windows answers accessibility within 500 ms. It used to throw.

### Fixed

- On GNOME and COSMIC, opening an app no longer turns on the session screen reader. Apps that only publish a full accessibility tree while a screen reader is running stay in the tree, and key events are not forwarded to one.
- On Linux, `Machine.foregroundApp()`, `Instance.content()`, and `Machine.loopback()` throw when the platform does not support them, instead of panicking.
- On Linux, typing a shifted character holds Shift.
- `Machine.key` accepts letter, digit, and US punctuation keys on Linux. On macOS it accepts punctuation, `NumpadEnter`, `Clear`, `Apps`, and the Windows-style modifier names `LWin`, `RWin`, `LMenu`, and `RMenu`. Browser, launch, sleep, IME, and 3270 keys, plus `Scroll`, `ScrollLock`, `Break`, `SysReq`, and `ScriptSwitch`, are available on Linux as well as the other platform that already had them.
- `Key.LMenu` presses left Alt on Linux. It used to press the context-menu key; use `Key.Apps` for that key.
- `keyFromString` accepts a single punctuation character (`-`, `=`, `,`, `.`, `;`, `/`, `` ` ``, `[`, `\`, `]`, `'`) and the names of the new keys.
- The Windows addon no longer needs the Microsoft Visual C++ Redistributable (`VCRUNTIME140.dll`) to load.
- On Linux, accessibility snapshots and trees of a Chrome window include the web page, not only the browser UI.
- On Linux, reading the accessibility tree of a Chrome page with a slider no longer crashes Chrome.
- On Linux, accessibility snapshots and trees of GTK message dialogs and file, color and font choosers show the dialog. They used to fail or show the app's main window.
- On Linux, GTK menus list their items in the order they are shown.
- `Image.fromBase64` turns JPEG, WebP and PNG images upright according to their EXIF orientation.
- A panic in a native function or method throws a JavaScript `Error` with the panic message instead of aborting the Node process.
- Screenshots work below macOS 14, where they used to abort the Node process. They are taken with CoreGraphics there, and the cursor is drawn in unless it is hidden.
- `Machine.loopback` throws an error below macOS 13, which can't capture system audio, instead of aborting the Node process.
- Screenshots on macOS free the objects they create. Each one used to leave about ten alive until the process exited.
- The macOS addon loads on macOS 10.15 and later. Below 12.3 it used to fail to load, because it linked ScreenCaptureKit (macOS 12.3+) as required.

## [14.0.0] - 2026-09-26

### Added

- `AskModel.askJson(prompt, text, images, schema)` returns one JSON value and checks the reply locally against the schema. A model that does not support it throws before the request. `AskModel.jsonSchemaAliases()` lists the models that do.
- `DecisionModel.decide(state, questions)` answers a set of `noul`, `choice`, and `score` questions in one call. Each question's name is a property of the result, and `answers.usage` is the reported token usage or `null`.

### Changed

- `SnapshotPrintOptions.maxDepth` is removed. Printed snapshots no longer take a depth cap; the walk stops at a fixed internal depth.

## [13.0.0] - 2026-09-05

### Added

- `searchRelative(candidates, landmarks, relation)` — keep candidates whose box matches a `(candidate, landmark) => boolean` callback against at least one landmark.
- `BoundingBox` spatial predicates, matching the Rust methods: `isAbove`, `isBelow`, `isLeftOf`, `isRightOf`, `sameRow` / `sameColumn` (center + tolerance), `containsBox`, `isContainedIn`, `containsPoint`, `intersects`, `overlapsX`, `overlapsY`, `shortestDistanceTo`. `equals` compares corners (Rust `Eq`; `===` is still identity). `width` / `height` / `center` / `area` / `overlapArea`, `fromXywh(x, y, width, height)`, and `toString` (Playwright `{x, y, width, height}`).

### Changed

- `BoundingBox` is now a class (`new BoundingBox(left, top, right, bottom)`) with those methods. Corner fields are read-only. `boundingBox()` on windows, nodes, screens, and indexed snapshots returns a class instance. Snapshot / `find` / `findByDescription` nodes expose `boundingBox: BoundingBox | null` (`null` when the platform has no box). `drawBox` takes a `BoundingBox`. A degenerate constructor (`right <= left` or `bottom <= top`) throws.

## [12.1.1] - 2026-08-28

## [12.1.0] - 2026-08-26

### Added

- `clickablePoint(allowDescendants?)` on `AccessibilityNode`, `AccessibilityTree` (by ref id), and `AccessibilitySnapshot` (by index) — a screen point `[x, y]` where a pointer click actually lands on the element, verified by hit-testing (Windows: UIA `GetClickablePoint`; macOS/Linux: UIA's probe ladder — center, edge midpoints, sparse grid, diagonal — checked against the platform hit test; Android: bounds center, unverified). `allowDescendants` (default `false`) also accepts a point landing on a node inside the element; a point landing on an ancestor never counts. Throws with the reason (naming the covering element when known) when no verified point exists — obscured, offscreen, or zero-sized — instead of guessing a center that would click something else.

## [12.0.3] - 2026-08-25

### Added

- `showMenu` on `AccessibilityNode`, `AccessibilityTree` (by ref id), and `AccessibilitySnapshot` (by index) — opens an element's context menu semantically (the right-click equivalent) without synthesizing pointer input, so it works on background/obscured windows; note the opened menu itself typically appears topmost/focused. Maps to `IUIAutomationElement3::ShowContextMenu` on Windows, `AXShowMenu` on macOS, the toolkit's advertised show-menu action on Linux, and a long-press on Android. Throws when the element doesn't support it, so callers can fall back to a coordinate right-click at the element's bounds.

## [12.0.2] - 2026-08-25

## [12.0.2-rc1] - 2026-08-19

### Added

- `Window.normal()` — put the window on-screen at its restored size, neither minimized nor maximized. No-op when already normal. Replaces the old `restore()` / `unmaximize()` pair with one named end-state (`ShowWindow(SW_SHOWNORMAL)` on Windows; clear `AXMinimized` then `AXFullScreen` on macOS; remove the EWMH maximized atoms and map the window on Linux).
- `Instance.root()` — root accessibility node of this application (macOS: the app element including the menu bar; Windows/Linux: the process accessibility root; Android: the current screen root, instance must be in the foreground). This is the replacement for the removed `Machine.processRoot(pid)`. It was listed in the 12.0.0-rc1 notes but missing from the bindings until now.

### Changed

- **Breaking:** `Window.restore()` and `Window.unmaximize()` are removed in favor of `Window.normal()`. The old pair were inverses of `minimize` / `maximize` that left the other state alone (`restore()` never un-maximized; `unmaximize()` never un-minimized). `normal()` always ends in the on-screen, neither-minimized-nor-maximized state. Replace both call sites with `normal()`.
- **Breaking:** `Machine.windowsForPid(pid)` is removed. Use `instance.windows()` — windows belong to an instance, and on Windows an instance is app-scoped (it stores no PID). If you only have a pid, filter `machine.windows()` by `window.pid` (this also replaces the `machine.windowsForPid(pid)[0]` migration the 12.0.0 notes suggested for `AccessibilityTree.fromPid`).
- **Breaking:** `Machine.processRoot(pid)` is removed. Use `instance.root()` or `AccessibilityTree.fromInstance(instance)` — accessibility trees are addressed by instance, not by process id (Android never supported process-scoped trees).
- `App.open(..., waitForLoadComplete)` waits until the instance has a window (or the platform reports launch finished), up to twenty seconds, instead of a short fixed delay. Desktop timeouts are logged; Android treats them as errors. Pass `false` for apps that never show a window. Existing windows of an already-running app satisfy the wait immediately — this does not wait for a window or tab the call may add.
- `Window.minimize()` / `Window.maximize()` are named end-states (no-op when already in that state). `maximize()` shows a minimized window maximized; on macOS `minimize()` leaves full screen first.
- `Instance.pid` is diagnostic only. On Windows the instance is app-scoped and the PID is resolved lazily from a window or matching process (may be `null` while the app has no window yet). On Linux it follows a single-instance handoff to the surviving process.

## [12.0.1-rc1] - 2026-08-06

### Added

- macOS `Window` background input methods (`backgroundMoveMouse`, `backgroundButton`, `backgroundClick`, `backgroundScroll`, `backgroundText`, `backgroundKey`, `backgroundKeyUnicode`, `backgroundKeyOther`, `backgroundRaw`) send input to that specific window without moving the system cursor or bringing its application to the foreground. The methods throw as unsupported on other platforms.

## [12.0.0-rc2] - 2026-07-30

### Added

- `Machine.systemRoot()` — root accessibility node spanning everything currently accessible: on desktops the system-wide root (its children are the running applications), on Android a snapshot of everything currently shown on screen (which can span the foreground app, the system bars, and a split-screen neighbor).
- `AndroidExtras.swipe(fromX, fromY, toX, toY, durationMs)` (via `machine.asAndroid()`) — touch swipe between two points in absolute device pixels, holding the finger down for `durationMs`. The cross-platform mouse lowering always synthesizes a fixed 200ms drag, so gesture timing (a brief fling with momentum vs a slow deliberate drag) was previously inexpressible.

### Changed

- **Breaking:** `Machine.root()` is renamed to `Machine.focusedRoot()` and `Machine.rootForPid(pid)` to `Machine.processRoot(pid)`, matching the underlying simulang-rs API and disambiguating from the new `Machine.systemRoot()`. Same signatures and behavior; update call sites.
- **Breaking:** `Screenshot.toGlobalDesktopCoordinates(...)` is renamed to `Screenshot.toMachineCoordinates(...)`, matching the underlying simulang-rs API. The result is in the owning machine's canonical coordinate space — on an Android machine that is the device screen, not a "global desktop", so the old name was wrong there. Same signature and behavior; update call sites.

## [12.0.0-rc1] - 2026-07-22

### Added

- `Machine` — the new single entry point for all automation, unifying the local desktop and ADB-connected Android devices behind one API. Obtain one with `Machine.local()` (infallible, zero-cost) or `Machine.android(endpoint, appiumBase?)` (connects over adb to a device running the uiautomator2/appium server). Identify it with `machine.os` (`'macos' | 'windows' | 'linux' | 'android'`, via the new `Os` string enum) and `machine.id` (hostname / adb serial). Every handle a machine returns stays bound to that machine, so the same script drives any backend:
  - **Apps**: `app(name)` (exact launcher name or Android package name), `fuzzyApp(query)`, `apps()`, `defaultBrowser()`, `foregroundApp()`.
  - **Windows**: `focusedWindow()`, `windows()`, `windowsForPid(pid)`, `windowAtPoint(x, y)`. On Android a "window" is an application task (a recents-overview entry).
  - **Accessibility**: `root()`, `rootForPid(pid)`, `nodeAtPoint(x, y)`, `snapshot()`.
  - **Screens / screenshots**: `screens()`, `mainScreen()`, and `screenFromMouse()` return machine-bound `Screen` handles (on Android all three resolve to the device's single screen); capture with `screen.screenshot(hideCursor)`, or grab a region in global desktop coordinates with `machine.screenshotCropped(x, y, width, height, hideCursor)`.
  - **Files**: `file(path, createMissing)`, `dir(path, createMissing)`, and `tempDir()` return machine-bound `File` / `Directory` handles, so the same file API reads and writes an Android device's filesystem over adb. Locally a relative path resolves against the `SimularFiles` root; on Android paths must be absolute.
  - **Audio**: `loopback(format)`, `microphone(format)`, and `player()` return machine-bound `Loopback`, `Microphone` (new), and `AudioPlayer` handles; `format` is an `AudioFormat` object (`{ sampleRate, channels }`). Not supported on Android yet — the three constructors throw there, but the signatures will not change when support lands.
  - **Mouse** (flat methods, replacing `MouseController`): `mouseButton(button, direction)`, `moveMouse(x, y, coordinate)`, `scroll(deltaX, deltaY)`, `mouseLocation()`. On Android there is no real cursor: a left press+release becomes a tap or swipe at the recorded cursor location.
  - **Keyboard** (flat methods, replacing `KeyboardController`): `typeText(text)`, `key(key, direction)`, `keyUnicode(char, direction)`, `keyOther(value, direction)`, `keyRaw(keycode, direction)`.
  - **Clipboard** (flat methods, replacing `Clipboard`): `getClipboardString()`, `setClipboardString(value)`, `getClipboardImage()`, `setClipboardImage(image)`, `clearClipboard()`, `pasteText(value)`. The two setters return a `ClipboardContent` snapshot of what the clipboard held before the write (`text` and `image` getters); nothing is restored automatically. On Android, `pasteText` commits the text through the device's input channel without touching the host clipboard.
  - **Escape hatch**: `asAndroid()` returns the phone-only surface (`AndroidExtras`), or `null` on the local desktop. Phone-only controls: `serial`, `notifications()`, `quickSettings()`, `collapseShade()`, `landscape()`, `portrait()`, `setPackageEnabled(package, enabled)`.
- Android support throughout the handle classes: `App`, `Instance`, `Window`, and `AccessibilityNode` now work identically against a local desktop or an Android device. Android accessibility nodes come from uiautomator snapshots; their action methods (`activate`, `setValue`, …) resolve back to the live screen.

### Changed

- **Breaking:** `App`, `Instance`, `Window`, `Screen`, `File`, `Directory`, and `AccessibilityNode` are now machine-bound handles obtained from a `Machine` (or from another handle). Instance methods, properties, and semantics are unchanged except where noted below, but the constructors and static factories are gone — see the removals below for the migration map.
- **Breaking:** `AccessibilitySnapshot.fromForeground()` and `AccessibilitySnapshot.fromPid(pid)` were removed; construct via `AccessibilitySnapshot.fromNode(machine.root())` / `fromNode(machine.rootForPid(pid))` or `AccessibilitySnapshot.fromWindow(window)` instead.
- **Breaking:** `Machine.setClipboardString` and `Machine.setClipboardImage` return a `ClipboardContent` snapshot (with `text` and `image` getters) instead of the previous string content, so an image previously on the clipboard is no longer lost. Replace `const prev = machine.setClipboardString(s)` with `const prev = machine.setClipboardString(s).text`.
- **Breaking:** `Instance.pid` is `number | null` (was `number` with `0` meaning unknown), matching simulang-rs's `Option<i32>`.
- **Breaking:** `AccessibilityNode.children()` throws when the subtree has been torn down or the children attribute is unreadable (was: returned an empty array). Tree walks (`snapshot`, `scoredSearch`, `childrenCollapsed`) still treat such failures as "no children".
- **Breaking:** `Window.pid` reads the pid live from the platform on each access and throws when it cannot be resolved (was: cached at enumeration time). Windows whose pid cannot be read are no longer silently dropped from `machine.windows()`, `machine.windowsForPid()`, `machine.focusedWindow()`, `machine.windowAtPoint()`, and `instance.windows()`.
- `Window.screen()` now works for Android windows too (returns the device's screen); previously it threw for windows of an Android machine.
- `AccessibilityTree` is rebuilt on the machine-bound types, extending it beyond Windows/macOS: `fromWindow(window)` accepts any machine's window (including Android tasks and Linux windows), and the new `fromInstance(instance)` works on every backend. Scoping is unchanged: on macOS `fromInstance` covers the whole application (every window plus the app menu bar), everywhere else a single window; `fromWindow` is window-scoped on every platform. `fromWindow` no longer throws (root resolution failures surface on the first snapshot instead).
- `Instance.root()` — root accessibility node of the application (macOS: app element including the menu bar; Windows/Linux: process root; Android: current screen root, instance must be focused).
- **Breaking:** `AccessibilityTree.fromForeground()` and `AccessibilityTree.fromPid(pid)` were replaced by `AccessibilityTree.fromInstance(instance)` — the old factories always targeted the local machine, while an `Instance` carries its machine. Migrate `fromForeground()` to `fromInstance(machine.foregroundApp())`; migrate `fromPid(pid)` to `fromInstance` if you have the instance, or `fromWindow(machine.windowsForPid(pid)[0])` if you only have a pid.
- **Breaking:** `AccessibilityTree.fromHwnd(id)` and the `windowId` getter were removed — both leaked the platform-specific window identity (HWND on Windows, PID on macOS). Obtain a window via `machine.windows()` / `machine.windowAtPoint(x, y)` and use `AccessibilityTree.fromWindow(window)`; read the pid from `window.pid`.
- The `sai` compatibility subpath now drives all primitives through one `Machine.local()` instance instead of per-controller singletons; primitive behavior is unchanged.

### Removed

- **Breaking:** `AccessibilityNode.controlType` (getter) and the `controlType` field on snapshot nodes. The numeric control type id was only meaningful on Windows (UIA `ControlType.Id`); other platforms returned `0` or a platform-specific numbering that wasn't comparable across backends. Use `localizedControlType` (human-readable, populated everywhere) or the normalized ARIA `role` instead.

The remaining removals are covered by `Machine` methods; migration map:

- `MouseController` → `machine.mouseButton` / `machine.moveMouse` / `machine.scroll` / `machine.mouseLocation` (the `button` and `location` methods gained the `mouse` prefix; `moveMouse` and `scroll` kept their names).
- `KeyboardController` → `machine.typeText` / `machine.key` / `machine.keyUnicode` / `machine.keyOther` / `machine.keyRaw` (`text` became `typeText`, `raw` became `keyRaw`; the rest kept their names).
- `Clipboard` → `machine.getClipboardString` / `setClipboardString` / `getClipboardImage` / `setClipboardImage` / `clearClipboard` / `pasteText`.
- `System.listApps()` → `machine.apps()`; `System.fuzzySearch(query)` → `machine.fuzzyApp(query)`.
- `App.exactName(name)` → `machine.app(name)`; `App.defaultBrowser()` → `machine.defaultBrowser()`; `App.exists(name)` → try `machine.app(name)` and catch.
- `Window.all()` → `machine.windows()`; `Window.allForPid(pid)` → `machine.windowsForPid(pid)`; `Window.focused()` → `machine.focusedWindow()`; `Window.fromPoint(x, y)` → `machine.windowAtPoint(x, y)`.
- `AccessibilityNode.fromFocusedApplication()` → `machine.root()`; `AccessibilityNode.fromPid(pid)` → `machine.rootForPid(pid)`; `AccessibilityNode.fromPoint(x, y)` → `machine.nodeAtPoint(x, y)`.
- `Screen.all()` → `machine.screens()`; `Screen.mainScreen()` → `machine.mainScreen()`; `Screen.fromCurrentMouseLocation()` → `machine.screenFromMouse()`; `Screen.fromWindow(window)` → `window.screen()`.
- `new File(path, createMissing)` → `machine.file(path, createMissing)`; `new Directory(path, createMissing)` → `machine.dir(path, createMissing)`; `Directory.temp()` → `machine.tempDir()`.
- `new LoopbackSource(channels, sampleRate)` → `machine.loopback({ sampleRate, channels })` (the handle is now called `Loopback`; `start`/`stop`/`record`/`drain` and the getters are unchanged).
- `AudioOutput.openDefault()` + `output.createPlayer()` → `machine.player()` (the `AudioPlayer` owns its output device connection; `Player`'s methods are unchanged).
- `readFile(path)` → `machine.file(path, false).read()`; `writeFile(path, content, append)` → `machine.file(path, true).write(content, append)` (then `file.path()` if you need the absolute path). The free functions always targeted the local machine and are gone so callers pick an explicit `Machine`.
- `screenshotFull(hideCursor, screen)` → `machine.screenFromMouse().screenshot(hideCursor)` (or capture a specific display via `machine.screens()` / `machine.mainScreen()` / `window.screen()`); `screenshotCropped(x, y, w, h, hideCursor)` → `machine.screenshotCropped(x, y, w, h, hideCursor)`.
- `enableAccessibilityForFrontmostApp()` → `machine.foregroundApp().enableAccessibility()`.

## [11.0.0-rc4] - 2026-07-20

## [11.0.0-rc3] - 2026-07-20

## [11.0.0-rc2] - 2026-07-17

## [11.0.0-rc1] - 2026-07-15

### Added

- `AccessibilityNode.childrenCollapsed()` — direct children with collapsible structural wrappers hoisted out: a collapsible child is skipped and its own recursively collapsed children take its place, preserving sibling order.
- `AccessibilityNode.isVisible` — `true`/`false` when the platform exposes a visibility attribute for the node (UIA `!IsOffscreen` on Windows, AT-SPI `Visible` + `Showing` states on Linux, Chromium's non-standard `AXVisible` on macOS), `null` when it doesn't (native macOS apps). The handle-walk counterpart of `AccessibilityTree.snapshot`'s `visibleOnly` filter, with the same Chromium caveat: compositor-driven visibility means rendered web content can still report `false`.
- `AccessibilityNode.automationId` now reads each platform's native stable identifier: UIA `AutomationId` on Windows, `AXIdentifier` on macOS, and AT-SPI `AccessibleId` on Linux.
- `Window.node()` — root `AccessibilityNode` of the window's accessibility subtree. Windows and Linux return cached subtrees when possible; macOS returns the window's `AXWindow` element.

- `AccessibilitySnapshot` — a materialized, indexed accessibility snapshot. Construct one via `AccessibilitySnapshot.fromNode(node)`, `.fromForeground()`, `.fromPid(pid)`, or `.fromWindow(window)`; every node of the pre-order walk gets a stable ref index that stays valid for the lifetime of the snapshot. `toStringWith(options?)` (also available as `print`) renders Playwright-style `- role "name" #automationId [ref=N]: "value"` lines with structural, interactive, depth, and character filters. Resolve refs with `node(index)`, inspect them with `len()`, `isEmpty()`, and `boundingBox(index)`, or act with `click`, `activate`, `setValue`, `toggle`, `select`, `expandCollapse`, `scrollIntoView`, and `setFocus`. Compatibility aliases remain available as `nodeCount`, `getBounds`, and `focusElement`.

## [10.1.0] - 2026-07-08

### Added

- `Window.restore()` — restore a minimized window to whatever state it had before minimizing (normal or maximized). No-op when the window is not minimized; never un-maximizes a visible maximized window. Backed by `ShowWindow(SW_RESTORE)` (Windows), clearing `AXMinimized` (macOS), and mapping the window (Linux).
- `Window.isMinimized()` and `Window.isMaximized()` — probe the window's current visual state. `isMaximized()` reports `false` for minimized windows even when they would restore to maximized; on macOS it reports the full-screen state (the zoom button `maximize()` presses enters full screen on modern macOS).
- `Window.unmaximize()` — return a maximized window to its normal size and position (inverse of `maximize()`). No-op when the window is not maximized; never touches a minimized window. On macOS it leaves full screen.

## [10.0.0] - 2026-07-03

### Added

- `Window.focused()` — the window that currently has keyboard focus, or `null` when nothing is focused (no windows open, focus on the desktop, or the frontmost app has no focused window). The read-side counterpart to the instance method `Window.focus()`. Backed by `GetForegroundWindow` (Windows), the frontmost app's `AXFocusedWindow` (macOS), and `_NET_ACTIVE_WINDOW` (Linux); throws only on genuine backend failures.
- `ImageGenModel` for generating images from a text prompt through a provider's `image_gen` service. `generate(prompt, quality?, aspectRatio?, images?)` returns a `[image, description]` tuple — the generated `Image` and the model's text description. `quality` (`ImageQuality.Fast` / `.Pro`) and `aspectRatio` (`ImageAspectRatio.Square`, `.Landscape16x9`, …) are type-safe enums defaulting to `Fast` / `Square`. Optional reference images are downscaled / transcoded and size-checked against the model's configured limits before sending. Discover aliases with `ImageGenModel.availableAliases()`; the bundled `simular_cloud` provider advertises `simular_image_gen`.
- `Image.drawBox(bounds, thickness, red, green, blue)` and `Screenshot.drawBox(...)` — paint the outline of an axis-aligned `BoundingBox` (e.g. the result of `Window.boundingBox()` or `AccessibilityNode.boundingBox()`) with an inset border `thickness` pixels wide in an opaque RGB color. On `Image` the box is in image pixels; on `Screenshot` it is in **global desktop** coordinates (converted to image pixels internally), so a grounding or element box can be passed straight in. Out-of-bounds pixels are clipped; throws on zero thickness or a degenerate box (`right <= left` / `bottom <= top`). Companion to `drawDot` for annotating bounding boxes.

### Breaking

- `Screenshot.drawDot(x, y, ...)` now interprets `(x, y)` as **global desktop** coordinates (the same space `Screenshot.ground` returns and `MouseController` consumes) rather than screenshot image pixels; the point is converted to image pixels internally, inverting the capture offset and any resampling. This lets a `Screenshot.ground` result or an element's `boundingBox()` corner be drawn without manual conversion. Update call sites that passed raw image-pixel coordinates to `Screenshot.drawDot` to pass global desktop coordinates instead. `Image.drawDot` is unchanged (still image pixels).

## [9.0.0] - 2026-06-29

### Added

- `Image.fromBase64()` now accepts GIF and WebP data URLs/payloads.
- `Image.base64DataUrl()` and `Screenshot.base64DataUrl()` for returning MIME-prefixed data URLs.
- Bundled OpenRouter config now advertises `openrouter_claude_opus` for both `AskModel` and `GroundingModel`, including Claude-specific grounding coordinate scaling and image size/format limits.
- `StateSatisfiesModel` for evaluating screen state against a natural-language condition through the dedicated state-satisfaction provider.

### Changed

- `Image.base64()` and `Screenshot.base64()` now return raw base64 without a `data:image/...;base64,` prefix, matching the Rust API. Use `base64DataUrl()` when a MIME-prefixed data URL is needed.

## [8.1.0] - 2026-06-23

### Added

- `AccessibilityNode.parent()`, `ancestors()`, direct/strict ancestry checks, and `lowestCommonAncestor(other)` for navigating accessibility-tree relationships. `parent()` returns `null` when a node has no parent, `ancestors()` stops only when the parent chain is fully resolved, and both throw on lookup failure; `lowestCommonAncestor` returns a `[node, level]` tuple where `level` is from the reached parentless node, returns `null` only for resolved unrelated trees, and throws if either parent chain cannot be resolved.
- `Window.screenshot(hideCursor)` — captures just this window's pixels from its own backing store (macOS `ScreenCaptureKit` window filter / Windows `Windows.Graphics.Capture`), so occluding windows don't bleed through and hardware-accelerated content (Chrome, Electron, D3D apps) is captured correctly; off-display or minimized windows throw.
- `Window.ground(model, concept)` — locate a concept within this window and return its global desktop coordinates (sugar for `screenshot(true).ground(model, concept)`); restricting the search to the window's bounds is faster and more accurate than grounding a full-screen screenshot.
- `AccessibilityNode.url` — the node's raw hyperlink target as a `string`, or `null` when the node isn't a link, has no target, or the platform doesn't expose it.
- `Image.drawDot(x, y, radius, red, green, blue)` and `Screenshot.drawDot(...)` — paint a filled opaque RGB disc at an image-pixel coordinate (companion to `drawGrid`; `radius` 0 paints a single pixel, out-of-bounds points are no-ops). Handy for annotating grounding results.

### Changed

- Frame-relative input on a `Window` (`moveMouse`, `click`) now throws when the target point maps off every connected display, instead of letting the OS silently clamp the cursor to a screen edge and click the wrong location.

## [8.0.0] - 2026-06-05

### Added

- `AccessibilityNode.fromPoint(x, y)` — element under a screen coordinate via the platform hit-test (UIA `ElementFromPoint` on Windows, `AXUIElementCopyElementAtPosition` on macOS, recursive AT-SPI `GetAccessibleAtPoint` on Linux). Coordinates are global desktop coordinates in OS-native units (physical pixels on Windows/Linux, logical points on macOS), the same space as `boundingBox()` and `MouseController`; returns an uncached, one-shot handle for reading properties such as `.boundingBox()` / `.overallDescription`, or `null` when the point has no accessible element (empty desktop, gaps, or — on Linux — outside the focused app). Throws only on a genuine backend failure.
- `AccessibilityTree.findByDescription(description)` — every node whose `overallDescription` exactly equals `description` (pre-order depth-first)
- `GroundingModel.checkAuth()`, `AskModel.checkAuth()`, and `SttModel.checkAuth()` — probe the provider's auth-check endpoint to validate credentials before launching any UI automation. Throws (and logs a warning) on rejection or transport failure; no-op for providers without an auth-check endpoint. Idiom: `try { model.checkAuth() } catch { process.exit(1) }`.

### Changed

- `GroundingModel.default()` / `AskModel.default()` / `SttModel.default()` now produce a per-candidate diagnostic when no provider has working credentials, naming each provider and explaining exactly why its credentials were unavailable (env var unset, env var empty, credentials file missing, …). The previous error misleadingly said "no provider advertises a VLM service" even when the provider was correctly configured but its API-key env var was unset.
- Corrected the documented coordinate space across the API (`MouseController`, `Window.boundingBox()`, `AccessibilityNode.boundingBox()` / `fromPoint()`, `Screen.boundingBox()`, screenshots, and grounding output). Coordinates are in **OS-native units** — physical pixels on Windows/Linux and **logical points on macOS** (where one point spans two hardware pixels on a 2× display) — not uniformly "physical pixels" as previously stated. Behavior is unchanged; coordinates still round-trip between these APIs without conversion on a given OS.

### Breaking

- `Image.addGrid()` and `Screenshot.addGrid()` are renamed to `drawGrid()` to match the underlying `simulang-rs` API. Same signature and behavior; update call sites from `.addGrid(w, h)` to `.drawGrid(w, h)`.
- `Screenshot.toGlobalPhysicalPixels()` is renamed to `Screenshot.toGlobalDesktopCoordinates()`. The old name implied physical pixels, but the result is in the canonical global-desktop space (OS-native units — logical points on macOS, physical pixels on Windows/Linux). Same signature and behavior; update call sites from `.toGlobalPhysicalPixels(...)` to `.toGlobalDesktopCoordinates(...)`.

## [7.0.1] - 2026-05-22

## [7.0.0] - 2026-05-22

### Added

- `Instance.windows()` — enumerate visible top-level windows belonging to a specific opened application (companion to the global `Window.all()` / `Window.allForPid()` enumerators).
- `Window.boundingBox()` — live bounding box of a window in global physical pixels (`right` / `bottom` exclusive, Playwright / DOM convention).
- `Screen.boundingBox()` — live bounding box of a screen in global physical pixels (matches `Window.boundingBox()` shape; secondary monitors may report negative `left` / `top`).
- `Instance.close()`, `Instance.kill()`, and `Instance.isRunning()` — request graceful exit, force-terminate, or poll whether the underlying process is still running.
- `Screen.all()`, `Screen.fromWindow(window)`, and `Window.screen()` — enumerate connected displays and find the screen a specific window lives on (multi-monitor support). Matches the OS-native algorithm (`NSWindow.screen` on macOS, `MonitorFromWindow` on Windows); throws when the window has no measurable overlap with any display.
- `Window.focus()` — bring a specific window to the foreground.
- `Window.moveMouse()`, `Window.button()`, `Window.click()`, `Window.scroll()` — frame-relative mouse input on a window. Coordinates are relative to the window's `boundingBox()` top-left (i.e. include the title bar / chrome); the caller is responsible for focusing the window first if needed.

### Changed

- Clarified that mouse coordinates in `MouseController` are in the **global virtual desktop** (top-left of the primary monitor at `(0, 0)`, physical pixels, may be **negative** on secondary monitors arranged to the left of / above the primary). The previous "current screen" wording was wrong on multi-monitor setups.

### Breaking

- `Screen.dimensions()` is removed; use `Screen.boundingBox()` and read its `right - left` / `bottom - top` (or the `left` / `top` origin). The previous `[x, y, width, height]` tuple shape was redundant with `Window.boundingBox()` and the accessibility-tree `BoundingBox`, and a single canonical shape is friendlier for AI agents driving the API.

## [6.0.1] - 2026-05-16

### Added

- `AskModel` (`AskModel.default()`, `AskModel.byAlias()`, `AskModel.availableAliases()`, `ask()`) — JS bindings for the `ask` LLM primitive (OpenAI-compatible chat completions, optional vision via `Image` attachments).

## [6.0.0] - 2026-05-15

### Added

- `setPauseHook(fn | null)` on the JS wrapper — synchronous hook invoked before every exported call; used by `@simular-ai/simulang-log-viewer` for pause/grab behavior without wrapping each API by hand.
- Default stderr logging on `import '@simular-ai/simulang-js'` — `initLogger` auto-installs unless overridden; filter follows `RUST_LOG` or `simulang_rs=info,warn`.
