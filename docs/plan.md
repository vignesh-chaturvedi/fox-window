# Build plan

Hold up both hands, stretch your thumbs and index fingers apart, and the shape between your four fingertips becomes a window. Whatever is behind it changes. If your face is behind it, you see your skull, or an anime version of yourself, or a fox mask at a night shrine.

The name comes from Japanese folklore. A *kitsune no mado*, or fox's window, is a window made with your fingers that shows what is hidden. In Naoko Awa's story of the same name, a fox dyes a boy's thumbs and index fingers blue first. So here your fingertips turn blue too.

## Decisions

| Decision | Reason |
| --- | --- |
| A web page, not Python and OpenCV | One link, no install. Graphics run on the GPU. It is also the only kind of project a visitor can try straight from the README. |
| TypeScript, Vite and plain WebGL2 | The picture is a few full-screen passes. A 3D engine would add weight without adding anything we need. |
| MediaPipe Tasks Vision 1.5.0 for hands, face, body and person outline | Still the best trackers that run in a browser. Apache-2.0. Hosted with the page, not on a CDN. |
| Each tracker in its own worker | Hands and face take about 30 ms together on an M2. On the page's own thread that would halve the frame rate. |
| Hands on the GPU, everything else on the CPU | Measured: face tracking is just as fast on the CPU, starts sooner, and leaves the GPU free for drawing. |
| Draw the frame that was tracked, not the newest one | The window then sits exactly on the fingertips, however fast they move. The price is about one camera frame of delay. |
| Refuse every request to another site | MediaPipe reports usage to Google about once a minute. No pictures, but still not something this page should do. |
| The skull is sculpted in code | No model file and no asset licence. It is baked into a 3D texture at start-up and X-rayed ray by ray, so thick bone is bright and thin bone is not. |
| DCT-Net for anime | The only model found with real anime faces and a permissive licence on both code and weights. |
| Our own WebGL2 code to run that network | It is only 18 convolutions. This saves an 11 MB runtime, works without WebGPU, and lets the work be spread over several screen refreshes. One face takes 22 ms of graphics time on an M2. |

## Phases

Each phase ends with a commit on `main`. All six are done.

1. **The window.** Camera, trackers in workers, the gesture, the glowing window that sits behind your fingers, and a drawn performer for people without a camera.
   *Done when* the window opens, follows, closes and survives a hand that drops out, with tests for each.
2. **What the window shows.** The effect interface and the first effects: manga, neon, thermal, code rain, a window into the past, and one that makes you vanish.
   *Done when* a new effect is one small file.
3. **X-ray.** A skull that turns with your head and opens its jaw with yours, plus hand bones, neck, collar bones and ribs.
   *Done when* eyes sit in sockets, teeth on the mouth, and it draws in under 4 ms.
4. **Anime.** DCT-Net on the GPU, with a drawn look for browsers that cannot run it. Also the fox mask at the shrine.
   *Done when* the page stays smooth while the network runs.
5. **Using it.** Change effect by closing and reopening your hands, cut effects on the beat, stretch past the edges to take over the whole picture, take photos, and record video in wide or tall format.
   *Done when* a clip can be recorded and shared without touching anything else.
6. **Shipping it.** End-to-end tests with a fake camera, a proper README, and a live page.

## Budget, on a MacBook Air M2

| | Target | Measured in Chrome |
| --- | --- | --- |
| Drawing, full HD | under 8 ms a frame | 1.1 to 3.5 ms, anime 8.4 ms with its network |
| Page | 60 frames a second while tracking runs | 60, with every effect |
| Camera pictures shown | as many as the camera gives | 25 to 29 a second out of 30 |
| Window against fingertips | 0 frames behind | 0 |
| Download before the first window opens | under 16 MB, then cached | 10 MB |

## Not now

Virtual camera for calls, more than one person at a time, uploading a video file, and a native app.
