# Research notes

What was looked at before building, in December 2026, and what came out of it. "Measured" means measured for this project on a MacBook Air M2 with 8 GB of memory, in Chrome 159. Everything else links to its source.

## What already exists

The gesture became a trend in the summer of 2026, under names like "manual tracking", "inverted square" and "finger frame". Most clips are edited by hand in CapCut. Many people then built live versions.

| Project | Stars | What it does well | What it leaves open |
| --- | --- | --- | --- |
| [finger-frame-effect-ai](https://github.com/sophiamyang/finger-frame-effect-ai) | 1,016 | AI styles inside the frame | Works on uploaded clips, needs an API key |
| [finger-frame-effect](https://github.com/sophiamyang/finger-frame-effect) | 315 | Live filters in the browser | No recording, no skeleton |
| [finger-frame-effect-lucy](https://github.com/sophiamyang/finger-frame-effect-lucy) | 240 | Live AI styles | Runs in the cloud with a key |
| [blinkface](https://github.com/xcc3641/blinkface) | 182 | 16 AI styles | Needs an NVIDIA GPU |
| [Filters](https://github.com/mishu006/Filters) | 177 | Eight filters in Python and OpenCV | The pinned install no longer works |
| [xray-mirror](https://github.com/Hashem-Al-Ghaili/xray-mirror) | 156 | A skull and brain that follow the face | A circle on one fingertip, not a hand frame |

Around 550 similar repositories appeared between April and December 2026, and 86% have no stars. A frame with filters is not enough to stand out. What was still missing:

1. A real skull that turns with the head, inside the true shape of the hands, with the person's own hand bones.
2. An anime look that runs on the visitor's machine, with no key.
3. A window that sits *behind* the fingers, so it looks like an object in the room.
4. Hard cuts on the beat, which is what the trend itself looks like.
5. A way to try it without a camera.

No code was copied from any of these. Several have no licence.

## Why not Python and OpenCV

It works, and `mediapipe` 1.5.0 supports Python up to 3.14 again. But a visitor has to install it, give the terminal access to the camera, and run it twice. OpenCV's Mac code [reports a failure the first time](https://github.com/opencv/opencv/blob/5.x/modules/videoio/src/cap_avfoundation_mac.mm), even if you click Allow. With an iPhone nearby, camera 0 can be the phone. In a browser it is one link and one click, and the drawing runs on the GPU from the start.

## Tracking

| Tracker | GPU | CPU | First result, GPU / CPU |
| --- | --- | --- | --- |
| Hands, two in view | **22.8 ms** | 35.6 ms | 5.7 s / 0.3 s |
| Face, with head pose | 13.1 ms | **13.8 ms** | 3.2 s / 0.1 s |
| Body, lite model | 12.7 ms | **16.7 ms** | 2.6 s / 0.2 s |
| Person outline | 1.6 ms, up to 23 ms | **9.1 ms** | 3.1 s / 0.1 s |

Measured, median per frame. Bold is what the app uses. The GPU's first result is slow because it has to compile shaders.

- In two workers, with hands on the GPU and face on the CPU, the page kept a steady 16.7 ms per frame while both ran.
- Results have [no fixed order](https://github.com/google-ai-edge/mediapipe/issues/4592) and both hands can get the same label, so hands are told apart by where they are.
- Closing a task [can crash](https://github.com/google-ai-edge/mediapipe/issues/6433). This also happened here, in a worker. Workers are ended instead.
- The person outline on the GPU [leaks memory](https://github.com/google-ai-edge/mediapipe/issues/6352), so it runs on the CPU.

### It phones home, and we stop it

Since version 1.0, MediaPipe reports usage to `odml.pa.googleapis.com` about once a minute, with [no switch to turn it off](https://github.com/google-ai-edge/mediapipe/issues/6407). No pictures are sent, only metrics. The maintainers say [blocking it is fine](https://github.com/google-ai-edge/mediapipe/issues/6306). A page's security policy does not reach into workers, so each worker refuses requests to other sites itself.

Measured with the timer shortened: without the guard, one POST left the browser. With it, none did.

## The skeleton

| Option | Verdict |
| --- | --- |
| A skull picture stretched over the face points | Never slips, but has no depth, no top of the head and no jaw. |
| A skull sculpted in code | Built first, then dropped. It turned and opened its jaw, but looked soft and simple next to real anatomy. |
| **Scanned bones** | **Chosen.** [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) has every bone and tooth as a separate mesh, free to use with credit. |

An X-ray is a sum: every bit of bone along the ray stops some light. So each bone is drawn as its thickness, back side minus front side, and all of them are added up. Rims come out bright and sockets dark without any painting. The jaw swings with yours, and every finger bone sits between two tracked joints.

## Anime

The first version used a neural network that redraws a face. These were the candidates:

| Model | Look | Weights licence | Verdict |
| --- | --- | --- | --- |
| [DCT-Net anime](https://github.com/menyifang/DCT-Net) | Big eyes, clean skin, thin lines | [Apache-2.0](https://modelscope.cn/models/damo/cv_unet_person-image-cartoon_compound-models) | Built, then dropped |
| [AnimeGANv2, PyTorch port](https://github.com/bryandlee/animegan2-pytorch) | Painted, normal eyes | MIT repository, weights not mentioned | Slower and less anime |
| [AnimeGANv3](https://github.com/TachibanaYoshino/AnimeGANv3) | Flat cartoon | Non-commercial | No |
| [White-box Cartoonization](https://github.com/SystemErrorWang/White-box-Cartoonization) | Flat cartoon | CC BY-NC-SA | No |
| [VToonify](https://github.com/williamyang1991/VToonify) | Detailed portraits | Non-commercial | Far too big |
| SD-Turbo | Anything | Conditional | 2.4 GB |

DCT-Net ran in 22 ms per face, but all of these have the same flaw. They keep your face and draw it as a cartoon, while what people want is to *become* a character. So the characters are now 3D figures, moved by the same trackers.

### Where the figure comes from

| Source | Licence | Verdict |
| --- | --- | --- |
| Characters from a series | Copyright of their makers | No. The characters here are original designs in that style. |
| [VRoid sample models](https://github.com/madjin/vrm-samples), such as HairSample_Male | [CC0](https://creativecommons.org/publicdomain/zero/1.0/), written into the files | **Chosen** for face, hands and top |
| AvatarSample A, B and C from the same collection | "Other" | No |

Only 350 kB of it is used. The face is made to look older, and hair, horns, fur, eyes, markings and scenes are made in code.

### What makes it look drawn

- Two or three flat tones with an edge of one pixel, instead of soft shading.
- The face is lit as if it were a smooth egg. Real normals give a blotchy face.
- Shadows of hair on skin come from a shadow map with a hard threshold.
- Ink lines are the figure itself, drawn once more, slightly larger and inside out.
- The lens is flatter than a real one that close. Webcams make noses big, and drawings do not have that.
- Eyes and brows show faintly through the hair in front of them.
- Two frames in black and white when the window opens.

## Sharp edges

The first round of effects was made of blurs, thresholds and glow. At full resolution that looks cheap. What replaced it:

- **The outline of the person** comes from the tracker as 256 × 256 pixels. A [guided filter](https://arxiv.org/abs/1505.00996) works out how it depends on colour in every small neighbourhood, and applies that rule to the full camera picture. That costs three tiny passes and gives single strands of hair.
- **Lines** are found across the direction in which things run and joined up along it, as in [Coherent Line Drawing](https://doi.org/10.1145/1274871.1274878) and [XDoG](https://doi.org/10.1016/j.cag.2012.03.004). For Neon, the crest of every edge is located to a fraction of a pixel, so each tube has the same width however strong the edge is.
- **Eyes, brows, lips and jaw** are drawn from the tracked points. They stay clean in bad light, where the picture is not.
- **Webcam noise** makes thin lines flicker. Where nothing moves, a picture is mixed with the ones before it.
- **Brightness** is measured against the skin in the picture, so that dark rooms and all skin colours work the same way.

Heat alone has no outlines. Real heat cameras therefore [press the edges of a normal camera into the picture](https://www.flir.com/discover/professional-tools/what-is-msx/), and Thermal does the same. Of the spots measured in [a study of healthy adults](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9804027/), the inner corners of the eyes were the warmest, so that is where the mark sits.

A clear glass version of you was also built. It needs to know the room behind you, which a camera cannot see while you sit still. Chrome only needs your shape.

## The gesture

- A window opens when both hands show a straight index finger with the thumb well apart, for about a tenth of a second. It closes at a much smaller size than it opens at, so it does not flicker.
- Distances are measured in palms, so it works close up and far away.
- A hand that drops out for up to a third of a second is treated as still there.
- The [One Euro filter](https://gery.casiez.net/1euro/) steadies still hands and barely delays fast ones.
- Joining the fingertips in a fixed order crosses itself about half of the time. The outline is checked and re-joined.

## Strings

- **Length to note.** Every note gets the same share of the length. Real strings halve their length for each octave, but hands cannot aim at the few centimetres that would leave for high notes.
- **Which fingers.** On recorded window poses, thumb and middle finger never came closer than 0.79 palms. Next to windows a pinch counts from 0.38, and the index finger has to be 0.33 away, because one that pinches takes the middle finger along. Once somebody asks for strings, the index finger counts as well, from 0.27.
- **Meant or not.** Hands often travel with their fingers half closed. On recorded hands those averaged 0.21 palms or more on the way, and pinches that meant it 0.12 to 0.14. So one hand only draws a string when the average is below 0.18.
- **Two hands.** While one pinches firmly, the other often only half does. If it keeps still, it counts from 0.43.
- **Letting go** opens the fingers and moves the hand at the same time. A string therefore ends where the fingers were closest in the last fifth of a second.
- **Pointing is not pinching.** A finger that pinches stays about 0.8 as long as when it is straight. One in a fist, where the thumb may rest on it, measures about 0.35.
- **A pluck** is a fingertip that has crossed a string between two pictures, faster than three palms a second. On its way back it is slower, and stays silent. Guessing plucks ahead of time was tried, and played wrong notes.
- **The sound of a pluck** is a wave that runs around a loop as long as one swing, losing its highs on the way ([Karplus and Strong, extended by Jaffe and Smith](https://ccrma.stanford.edu/~jos/pasp/Extended_Karplus_Strong_Algorithm.html)). Most recipes start it with noise. Then every note gets overtones of its own, and some sound an octave too high. It now starts with the shape that a finger leaves.
- **The piano** is a sum of tones. Its overtones were measured on a recording of a grand piano, including how far stiff wires push them up.
- **Worlds** change at most three times a second, however fast the song is. Faster [flashes can harm people](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) who react to them.

## The story

- [Fox Window hand sign](https://folklore.usc.edu/fox-window-hand-sign/), USC Digital Folklore Archives.
- *The Fox's Window and Other Stories* by Naoko Awa, translated by Toshiya Kamei, University of New Orleans Press, 2010. [About the author](https://japaneselit.net/tag/awa-naoko/).
