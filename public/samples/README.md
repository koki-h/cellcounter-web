# Original CellCounter sample

`original.jpg` is the original, unmodified `dummyCellImage.jpg` from
[koki-h/CellCounter](https://github.com/koki-h/CellCounter/blob/418d1d2ed2a00111899ce6e50e08179b97f82b55/CellCounter/dummyCellImage.jpg),
commit `418d1d2ed2a00111899ce6e50e08179b97f82b55`.

This image is provided as a demonstration of the app's controls and for
regression comparisons. A displayed count is an algorithm result, not a
manually established biological ground-truth count. Changing image resolution
or thresholds changes the counted contours.

For native-versus-WebAssembly comparisons, `tests/native-reference.py` decodes
this JPEG into `tests/fixtures/reference.png` and records the full-frame native
OpenCV results in `tests/reference-counts.json`. The lossless fixture avoids
comparing the output of different JPEG decoders.

## Upstream license

MIT License

Copyright (c) 2019 OPEN-SOURCE BIOWARE PROJECT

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
