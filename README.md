# Visual novel editor

A writing app for visual novels, made for the iPad. It runs in the browser, works offline, and exports stories as a zip for a Godot add-on to play.

Open the site in Safari, then choose Share, Add to Home Screen.

Stories stay on the device they are written on, unless you set up sync with your own GitHub repository. The access token is kept on the device only. This repository holds only the app and a sample story.

When any app file changes, change `VERSION` in `sw.js` too, or devices keep using their saved copy.

Run it locally with `npm start`. `npm run sample` rebuilds the sample story and needs the Godot project beside this folder.
