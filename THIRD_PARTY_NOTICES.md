# Third-party notices

## CellCounter (original iOS application)

The counting algorithm and sample image derive from koki-h/CellCounter,
commit 418d1d2ed2a00111899ce6e50e08179b97f82b55.
Copyright (c) 2019 OPEN-SOURCE BIOWARE PROJECT. MIT License (see LICENSE.txt
in the published app, LICENSE in the source repository).
https://github.com/koki-h/CellCounter

## OpenCV.js

This app uses OpenCV 4.12.0, distributed by the pinned npm package
@techstark/opencv-js 4.12.0-release.1. Its runtime is copied unchanged into
the published app at build time. The package's Apache License 2.0 is
included at vendor/OPENCV-JS-LICENSE.txt. Upstream notices embedded in the
runtime are preserved.
https://github.com/TechStark/opencv-js
https://github.com/opencv/opencv

There are no third-party analytics scripts, remote fonts, or runtime CDN
dependencies. Images selected by the user and camera frames stay on the
device; they are not uploaded by the app. The hosting provider may keep
ordinary request logs when serving the application files.
