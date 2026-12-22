# Visual novel editor

A writing app for visual novels, made for the iPad. It runs in the browser, works offline, and exports stories for the Godot project [visual-novel](https://github.com/Krefchenko/visual-novel) to play.

## On the iPad

Open the site in Safari, then choose Share, Add to Home Screen.

Write a scene as cards or as plain text, see it beside you, and play it from any line. The guide in the app (the three dots under the scene list, How to write a story) explains the rest.

## Where stories are kept

Stories stay on the device they are written on. My stories holds as many as you like, each with its own pictures and earlier versions. Nothing goes to a server unless you sync.

- **Export** makes a zip for Godot, which is also a backup.
- **Make a copy to share** makes one HTML file that plays the story in any browser.
- **Sync with GitHub** keeps the story in your own repository. Enter the repository as owner and name, the branch (`main`), the folder (`story`), and a fine-grained token with Contents set to read and write for that repository. The token stays on this device. If both sides changed the same thing, you choose, or keep both.

## What is in the repository

- The app: `index.html`, `app.js`, `sync.js` and the other `.js` and `.css` files.
- `runner.js` plays the preview. It must match the Godot project's VNRunner, and `sw.js` lists the files kept offline.
- `sample-story.zip` is the sample story, built by `npm run sample`.
- `tests/` holds the tests. `tools/` holds the scripts behind the npm commands.

## Running and testing locally

Use Node.js 22.

- `npm start` serves the editor at http://localhost:8321, for this computer only. Add `-- --lan` to reach it from other devices.
- `npm test` runs every test. Browser tests need Playwright: set `PLAYWRIGHT` to its folder, or they are skipped.
- `npm run sample` rebuilds `sample-story.zip` and the expected results in the Godot project's `tests/expected`. It looks for a folder named `visual-novel` beside this one, or uses `VN_PROJECT`.

## The VERSION rule

When any app file changes, change `VERSION` in `sw.js`, or iPads keep their saved copy. A new `.js` or `.css` file must also be listed in `FILES` in `sw.js`. A test checks this.
