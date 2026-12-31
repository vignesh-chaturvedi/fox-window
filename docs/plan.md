# Build plan

Hold up both hands, stretch your thumbs and index fingers apart, and the shape between your four fingertips becomes a window. Whatever is behind it changes. If your face is behind it, you see your skull, or an anime character who moves like you, or a fox mask at a night shrine.

The name comes from Japanese folklore. A *kitsune no mado*, or fox's window, is a window made with your fingers that shows what is hidden. In Naoko Awa's story of the same name, a fox dyes a boy's thumbs and index fingers blue first. So here your fingertips turn blue too.

## Decisions

| Decision | Reason |
| --- | --- |
| A web page, not Python and OpenCV | One link, no install. Graphics run on the GPU. It is also the only kind of project a visitor can try straight from the README. |
| TypeScript, Vite and plain WebGL2 | The picture is a few full-screen passes. A 3D engine would add weight without adding anything we need. |
| MediaPipe Tasks Vision 1.5.0 for hands, face, body and person outline | Still the best trackers that run in a browser. Apache-2.0. Hosted with the page, not on a CDN. |
| Each tracker in its own worker | Hands and face take about 30 ms together on an M2. On the page's own thread that would halve the frame rate. |
| Hands on the GPU, everything else on the CPU | Measured: face tracking is just as fast on the CPU, starts sooner, and leaves the GPU free for drawing. Hands start on the CPU and move over once the GPU has proven faster on this computer. |
| A full-HD camera, small copies for the trackers | The picture stays sharp. The trackers look at crops of about 224 pixels, so more would only cost them time. |
| Draw the frame that was tracked, not the newest one | The window then sits exactly on the fingertips, however fast they move. The price is about one camera frame of delay. |
| Refuse every request to another site | MediaPipe reports usage to Google about once a minute. No pictures, but still not something this page should do. |
| Real bones for the X-ray | From the BodyParts3D atlas, which is free to use with credit. A first version sculpted the skull in code, and it looked soft next to real anatomy. |
| Two anime characters of our own, as 3D figures | A first version let a neural network redraw your face. It looked like a cartoon of you, and nobody wants that. A character with its own hair, eyes and world does what fans expect, stays sharp at any size and costs less than a tenth of the graphics time. |
| One drawn pixel for every pixel of the screen, and edges that are worked out instead of blurred | Glow and soft edges looked cheap. Lines, dots and masks now have edges exactly one pixel wide at any size. |
| Next to windows, strings need thumb and middle finger. Once somebody asks for strings, any pinch will do | Thumb and index finger already make the window, and on recorded hands the middle finger never comes near the thumb meanwhile. But people pinch with the index finger, and the first person to try the strings did just that. |
| One hand can make a string, too | Two hands in front of a face hide each other, and the tracker loses one of them. |
| Sounds made in code, not recordings | Nothing to download, every note in tune, and no licences. |
| Hair, horns and fur made in code | They are the design. Generating them from curves makes them easy to change and adds nothing to the download. Only the face, hands and top come from a file of 350 kB. |

## Phases

Each phase ends with a commit on `main`. All eight are done.

1. **The window.** Camera, trackers in workers, the gesture, the glowing window that sits behind your fingers, and a drawn performer for people without a camera.
   *Done when* the window opens, follows, closes and survives a hand that drops out, with tests for each.
2. **What the window shows.** The effect interface and the first effects: manga, neon, thermal, code rain and a window into the past.
   *Done when* a new effect is one small file.
3. **X-ray.** A skull that turns with your head and opens its jaw with yours, plus hand bones, neck, collar bones and ribs.
   *Done when* eyes sit in sockets, teeth on the mouth, and it draws in under 4 ms.
4. **Anime.** Characters who move like you, down to blinks and fingers. Also the fox mask at the shrine.
   *Done when* they look like a frame from a series and the page stays smooth.
5. **Using it.** Change effect by closing and reopening your hands, cut effects on the beat, stretch past the edges to take over the whole picture, take photos, and record video in wide or tall format.
   *Done when* a clip can be recorded and shared without touching anything else.
6. **Shipping it.** End-to-end tests with a fake camera, a proper README, and a live page.
7. **Making it sharp.** After trying it for real: a full-HD camera, a point on every joint, real bones, anime characters instead of a cartoon filter, and every other effect redrawn with exact edges. Scan and Chrome are new.
   *Done when* a still at full resolution holds up on real people, in good light and on a noisy webcam.

8. **Strings.** Pull strings out of the air with thumb and middle finger, and play them. Songs that wait for you, a handbook, and a world for each string.
   *Done when* a recorded player's notes are heard on the right strings, and every hand that made a window before still does.

## Budget, on a MacBook Air M2

| | Target | Measured in Chrome |
| --- | --- | --- |
| Drawing, 2560 × 1440 | under 8 ms a frame | 1 to 4.2 ms, full screen 1.3 to 6.5 ms |
| Page | 60 frames a second while tracking runs | 60, with every effect |
| Camera pictures shown | as many as the camera gives | 27 to 30 a second out of 30 |
| Window against fingertips | 0 frames behind | 0 |
| Download before the first window opens | under 16 MB, then cached | 10 MB |

## Not now

Virtual camera for calls, more than one person at a time, uploading a video file, and a native app.
