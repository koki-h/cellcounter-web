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

## QR Code Generator

This app bundles qrcode-generator 2.0.4 by Kazuhiko Arase. Its ES module is
copied unchanged from the pinned npm package to vendor/qrcode.js at build
time. QR codes are generated locally without external services.
https://github.com/kazuhikoarase/qrcode-generator/tree/js2.0.4

MIT License

Copyright (c) 2009 Kazuhiko Arase

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Network and privacy

There are no third-party analytics scripts, remote fonts, or runtime CDN
dependencies. Images selected by the user and camera frames stay on the
device; they are not uploaded by the app. The hosting provider may keep
ordinary request logs when serving the application files.
